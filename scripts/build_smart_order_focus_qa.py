#!/usr/bin/env python3
"""Offline-only physical focus probe; no production source or provider changes."""
import os
from pathlib import Path

root=Path(os.environ["GITHUB_WORKSPACE"]).resolve()
scaffold=Path.cwd().resolve()
assert os.environ.get("GITHUB_ACTIONS")=="true"
assert scaffold==root/"qa-scaffold/android-app"
base=root/"scripts/build_smart_order_ring_qa.py"
# Reuse the verified offline builder, with a different package identity.
code=base.read_text().replace("in.bite.partner.qa","in.bite.partner.focusqa")
exec(compile(code,str(base),"exec"),{"__name__":"__main__","__file__":str(base)})
app=scaffold/"android/app"
java=list((app/"src/main/java").rglob("MainActivity.java"))
assert len(java)==1
activity=java[0]
s=activity.read_text()
marker="registerPlugin(BiteOwnerPushPlugin.class);"
assert s.count(marker)==1
activity.write_text(s.replace(marker,marker+"\n    registerPlugin(BiteFocusQaPlugin.class);",1))
owner=activity.parent/"BiteOwnerPushPlugin.java"
s=owner.read_text()
marker="blockedKey=pendingKey;stopPendingRing(false);"
assert s.count(marker)==1
# Observation only: preserve exact runtime focus-loss and stop semantics.
owner.write_text(s.replace(marker,
    "android.media.Ringtone observedRing=pendingRing; BiteFocusQaPlugin.beforeLoss(change,observedRing);\n"
    "                 "+marker+"\n"
    "                 BiteFocusQaPlugin.afterLoss(observedRing);",1))
(activity.parent/"BiteFocusQaPlugin.java").write_text(r'''package in.bite.partner.focusqa;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.Ringtone;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name="BiteFocusQA")
public class BiteFocusQaPlugin extends Plugin {
  private final Handler handler=new Handler(Looper.getMainLooper());
  private AudioManager audio;
  private AudioFocusRequest competing;
  private final Runnable releaseTask=()->release();
  private static int lossCount=0,lastChange=0;
  private static String playingBefore="unknown",playingAfter="unknown";
  private static String playing(Ringtone r){
    if(r==null)return "no";
    try{return r.isPlaying()?"yes":"no";}catch(Exception ignored){return "unknown";}
  }
  static void beforeLoss(int change,Ringtone r){
    lossCount++;lastChange=change;playingBefore=playing(r);playingAfter="unknown";
  }
  static void afterLoss(Ringtone r){playingAfter=playing(r);}
  private void release(){
    handler.removeCallbacks(releaseTask);
    if(audio!=null&&competing!=null){
      try{audio.abandonAudioFocusRequest(competing);}catch(Exception ignored){}
    }
    competing=null;audio=null;
  }
  @Override protected void handleOnPause(){release();super.handleOnPause();}
  @Override protected void handleOnDestroy(){release();super.handleOnDestroy();}
  @PluginMethod public void interrupt(PluginCall call){
    if(Build.VERSION.SDK_INT<28||getActivity()==null){call.reject("Unsupported device");return;}
    getActivity().runOnUiThread(()->{
      release();
      if(!getActivity().hasWindowFocus()){call.reject("QA must remain visible");return;}
      lossCount=0;lastChange=0;playingBefore="unknown";playingAfter="unknown";
      try{
        audio=(AudioManager)getContext().getSystemService(Context.AUDIO_SERVICE);
        if(audio==null){call.reject("Audio service unavailable");return;}
        competing=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
          .setOnAudioFocusChangeListener(change->{if(change!=AudioManager.AUDIOFOCUS_GAIN)release();},handler).build();
        int result=audio.requestAudioFocus(competing);
        if(result==AudioManager.AUDIOFOCUS_REQUEST_GRANTED)handler.postDelayed(releaseTask,5000);
        else release();
        JSObject out=new JSObject();out.put("granted",result==AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        call.resolve(out);
      }catch(Exception ignored){release();call.reject("Focus request failed");}
    });
  }
  @PluginMethod public void status(PluginCall call){
    if(getActivity()==null){call.reject("Activity unavailable");return;}
    getActivity().runOnUiThread(()->{
      JSObject out=new JSObject();
      out.put("lossCount",lossCount);out.put("lastChange",lastChange);
      out.put("playingBefore",playingBefore);out.put("playingAfter",playingAfter);
      out.put("competingActive",competing!=null);
      out.put("visible",getActivity().hasWindowFocus());
      call.resolve(out);
    });
  }
}
''')
html=app/"src/main/assets/public/index.html"
s=html.read_text()
marker='<p>After starting, lock and unlock the phone, then return to this screen. The foreground alert should resume if Android allows sound. This does not test actual FCM delivery or continuous locked-screen ringing.</p>'
assert s.count(marker)==1
s=s.replace(marker,'''<button id="focusqa">Test competing audio focus (5 seconds)</button>
<p>Start one synthetic ring and confirm you hear it. Stay on this screen and tap the focus button once. Report actual audio and the two Focus result lines. The same pending key stays quiet after a focus loss by design; stop then start a fresh test only if needed. No actual FCM delivery, cross-app or production acceptance.</p>''')
marker="document.getElementById('version').textContent="
assert s.count(marker)==1
s=s.replace(marker,'''document.getElementById('focusqa').onclick=async()=>{
 try{
  const api=window.Capacitor.Plugins.BiteFocusQA;
  const r=await api.interrupt();
  note('Competing focus granted: '+r.granted);
  const show=async()=>{try{const q=await api.status();note('Focus result: '+JSON.stringify(q));}catch{note('Focus status unavailable');}};
  setTimeout(show,1500);setTimeout(show,6500);
 }catch{note('Competing focus unavailable; inconclusive');}
};
'''+marker,1)
html.write_text(s)
print("Distinct offline focus QA package; actual callback observation, no credentials, no provider.")

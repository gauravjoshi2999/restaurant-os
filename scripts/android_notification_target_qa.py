#!/usr/bin/env python3
"""Run the actual generated Java notification methods against synthetic Android stubs.
No Firebase, Android SDK, credentials or network required. Requires local JDK 17+.
This is a scoped JVM regression, not a signed APK or physical device test.
"""
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = (root / 'android-app/patch_bite_fcm.py').read_text(encoding='utf-8')
fixture = (root / 'scripts/fixtures/android_notification_targets.java.template').read_text(encoding='utf-8')
order_start = source.index('  @PluginMethod\n  public void consumeOrderAction')
approval_comment = source.index('\n\n  // A pre-payment request', order_start)
approval_start = source.index('  @PluginMethod\n  public void consumeApprovalOpen', approval_comment)
approval_end = source.index('\n  @PluginMethod\n  public void disable', approval_start)
service_start = source.index('  @Override\n  public void onMessageReceived')
service_end = source.index('    manager.notify(notificationTag,0,builder.build());\n  }\n', service_start) + len('    manager.notify(notificationTag,0,builder.build());\n  }\n')
assert fixture.count('/* METHODS */') == fixture.count('/* SERVICE */') == 1
java = fixture.replace('/* METHODS */', source[order_start:approval_comment] + source[approval_start:approval_end]).replace('/* SERVICE */', source[service_start:service_end])
with tempfile.TemporaryDirectory(prefix='bite-notification-qa-') as directory:
    work = Path(directory)
    (work / 'Targets.java').write_text(java, encoding='utf-8')
    subprocess.run(['javac', '-d', str(work), str(work / 'Targets.java')], check=True, timeout=45)
    subprocess.run(['java', '-cp', str(work), 'Targets'], check=True, timeout=30)

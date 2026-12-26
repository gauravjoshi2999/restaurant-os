-- Opt in ONE reviewed hotel only. No default property or global switch.
-- Release operator must verify backup, cleanup, signed-off terms, CI, preview,
-- entitlement and endpoint readiness before binding the transaction-local setting.
begin;
do $policy$
declare
 target_id uuid := nullif(current_setting('bite.precheck_property',true),'')::uuid;
begin
 if target_id is null or not exists (
  select 1 from public.bite_properties p where p.id=target_id
   and 'reservations'=any(p.capabilities) and 'guest_register'=any(p.capabilities)
 ) then raise exception 'Select the reviewed hotel first';end if;
 if not exists(select 1 from cron.job where jobname='bite-pc-purge-v1' and active
  and schedule='*/15 * * * *' and command='select private.bite_pc_purge()') then
  raise exception 'Verify cleanup before activation';
 end if;
 insert into private.bite_pc_enabled(property_id,terms,privacy) values(target_id,
 $terms$प्री चेक-इन वैकल्पिक है। आप रिसेप्शन पर भी फ़ॉर्म भर सकते हैं। मूल पहचान पत्र रिसेप्शन पर दिखाएँ। आधार ज़रूरी नहीं है। आधार की फोटो न भेजें। कमरा स्टाफ की पुष्टि पर ही मिलेगा।
Pre check-in is optional. You can complete registration at reception. Present original ID on arrival. Aadhaar is optional. Do not upload an Aadhaar image. Staff confirm check-in at the desk.$terms$,
 $privacy$होटल के अधिकृत कर्मचारी इस बुकिंग के लिए आपके संपर्क, आने का समय, साथियों के नाम, अनुरोध और पहचान की जानकारी देखेंगे। केवल सहमति वाले साथियों का विवरण दें। लिंक अधिकतम 24 घंटे मान्य है। अस्थायी जानकारी चेक-इन या बुकिंग रद्द होने पर हटेगी। अवधि समाप्त होने पर 15 मिनट के भीतर सफ़ाई होगी। होटल का वैधानिक रजिस्टर अलग रहेगा। सुधार, सहमति वापस लेने या किसी प्रश्न के लिए होटल रिसेप्शन से संपर्क करें।
Authorised hotel staff review your contact details, arrival, companions, requests and identity information for this reservation. Include companions only with their consent. Links last up to 24 hours. Temporary details are removed on check-in or cancellation, or within 15 minutes after expiry. The hotel keeps statutory registration records separately. Contact hotel reception to correct information, withdraw consent or ask questions.$privacy$);
end $policy$;
commit;

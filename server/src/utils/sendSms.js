async function sendSms(to, message) {
  const accountSid=process.env.TWILIO_ACCOUNT_SID||'';
  const authToken=process.env.TWILIO_AUTH_TOKEN||'';
  const from=process.env.TWILIO_FROM_NUMBER||'';
  if(!accountSid||!authToken||!from||!to)return false;
  try{
    const credentials=Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const payload=new URLSearchParams({To:to,From:from,Body:String(message).slice(0,1500)});
    const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,{method:'POST',headers:{Authorization:`Basic ${credentials}`,'Content-Type':'application/x-www-form-urlencoded'},body:payload,signal:AbortSignal.timeout(5000)});
    if(!response.ok){console.warn(JSON.stringify({event:'sms_delivery_failed',status:response.status}));return false;}
    return true;
  }catch(error){console.warn(JSON.stringify({event:'sms_delivery_error',message:error.message}));return false;}
}

module.exports=sendSms;

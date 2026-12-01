const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');

const buckets = new Map();
const incrementScript = "local count=redis.call('INCR',KEYS[1]); if count==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return {count,redis.call('PTTL',KEYS[1])}";

function encodeCommand(parts) {
  return `*${parts.length}\r\n${parts.map(value => { const item=String(value); return `$${Buffer.byteLength(item)}\r\n${item}\r\n`; }).join('')}`;
}

function parseReply(buffer, offset=0) {
  if(offset>=buffer.length)return null;
  const marker=String.fromCharCode(buffer[offset]);
  const lineEnd=buffer.indexOf('\r\n',offset);
  if(lineEnd<0)return null;
  const line=buffer.toString('utf8',offset+1,lineEnd);
  const next=lineEnd+2;
  if(marker==='+')return {value:line,next};
  if(marker==='-')return {error:new Error(`Redis error: ${line}`),next};
  if(marker===':')return {value:Number(line),next};
  if(marker==='$'){
    const length=Number(line);
    if(length===-1)return {value:null,next};
    if(buffer.length<next+length+2)return null;
    return {value:buffer.toString('utf8',next,next+length),next:next+length+2};
  }
  if(marker==='*'){
    const length=Number(line);if(length===-1)return {value:null,next};
    const values=[];let cursor=next;
    for(let i=0;i<length;i++){const item=parseReply(buffer,cursor);if(!item)return null;if(item.error)return item;values.push(item.value);cursor=item.next;}
    return {value:values,next:cursor};
  }
  return {error:new Error('Unsupported Redis response.'),next};
}

function redisIncrement(key,windowMs) {
  const redisUrl=new URL(process.env.REDIS_URL);
  if(!['redis:','rediss:'].includes(redisUrl.protocol))throw new Error('REDIS_URL must use redis:// or rediss://.');
  const database=redisUrl.pathname.length>1?Number(redisUrl.pathname.slice(1)):0;
  if(!Number.isInteger(database)||database<0)throw new Error('REDIS_URL database path must be a non-negative integer.');
  const commands=[];
  if(redisUrl.password){
    const username=decodeURIComponent(redisUrl.username||'');
    commands.push(username?encodeCommand(['AUTH',username,decodeURIComponent(redisUrl.password)]):encodeCommand(['AUTH',decodeURIComponent(redisUrl.password)]));
  }
  if(database)commands.push(encodeCommand(['SELECT',database]));
  commands.push(encodeCommand(['EVAL',incrementScript,1,key,windowMs]));
  const expected=commands.length;
  return new Promise((resolve,reject)=>{
    const socket=redisUrl.protocol==='rediss:'
      ? tls.connect({host:redisUrl.hostname,port:Number(redisUrl.port||6379),servername:redisUrl.hostname})
      : net.createConnection({host:redisUrl.hostname,port:Number(redisUrl.port||6379)});
    let buffer=Buffer.alloc(0),replies=[],settled=false;
    const finish=(error,value)=>{if(settled)return;settled=true;socket.destroy();error?reject(error):resolve(value);};
    socket.setTimeout(4000,()=>finish(new Error('Redis rate-limit store timed out.')));
    socket.once(redisUrl.protocol==='rediss:'?'secureConnect':'connect',()=>socket.write(commands.join('')));
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      while(true){const parsed=parseReply(buffer);if(!parsed)break;buffer=buffer.subarray(parsed.next);if(parsed.error)return finish(parsed.error);replies.push(parsed.value);if(replies.length===expected){const result=replies.at(-1);if(!Array.isArray(result)||result.length!==2)return finish(new Error('Redis returned an invalid rate-limit response.'));return finish(null,{count:Number(result[0]),ttl:Number(result[1])});}}
    });
    socket.once('error',error=>finish(error));
  });
}

function redisPing() {
  const redisUrl = new URL(process.env.REDIS_URL);
  if (!['redis:', 'rediss:'].includes(redisUrl.protocol)) throw new Error('REDIS_URL must use redis:// or rediss://.');
  const database = redisUrl.pathname.length > 1 ? Number(redisUrl.pathname.slice(1)) : 0;
  if (!Number.isInteger(database) || database < 0) throw new Error('REDIS_URL database path must be a non-negative integer.');
  const commands = [];
  if (redisUrl.password) {
    const username = decodeURIComponent(redisUrl.username || '');
    commands.push(username
      ? encodeCommand(['AUTH', username, decodeURIComponent(redisUrl.password)])
      : encodeCommand(['AUTH', decodeURIComponent(redisUrl.password)]));
  }
  if (database) commands.push(encodeCommand(['SELECT', database]));
  commands.push(encodeCommand(['PING']));
  const expected = commands.length;

  return new Promise((resolve, reject) => {
    const socket = redisUrl.protocol === 'rediss:'
      ? tls.connect({ host: redisUrl.hostname, port: Number(redisUrl.port || 6379), servername: redisUrl.hostname })
      : net.createConnection({ host: redisUrl.hostname, port: Number(redisUrl.port || 6379) });
    let buffer = Buffer.alloc(0);
    let replies = 0;
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      socket.destroy();
      error ? reject(error) : resolve(true);
    };
    socket.setTimeout(4000, () => finish(new Error('Redis readiness check timed out.')));
    socket.once(redisUrl.protocol === 'rediss:' ? 'secureConnect' : 'connect', () => socket.write(commands.join('')));
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (true) {
        const parsed = parseReply(buffer);
        if (!parsed) break;
        buffer = buffer.subarray(parsed.next);
        if (parsed.error) return finish(parsed.error);
        replies += 1;
        if (replies === expected) {
          if (parsed.value !== 'PONG') return finish(new Error('Redis returned an invalid PING response.'));
          return finish();
        }
      }
    });
    socket.once('error', error => finish(error));
  });
}

function ipRateLimit({windowMs,max,message,namespace='default'}) {
  if(process.env.NODE_ENV==='production'&&!process.env.REDIS_URL)throw new Error('Production requires REDIS_URL for shared IP rate limiting. Configure a private Redis service before starting the API.');
  return async (req,res,next)=>{
    const ip=req.ip||req.socket.remoteAddress||'unknown';
    const now=Date.now();
    let count,resetAt;
    if(process.env.NODE_ENV==='production'){
      try{
        const secret=process.env.JWT_SECRET;
        if(!secret||secret==='replace-with-a-long-random-secret')throw new Error('A strong JWT_SECRET is required for rate-limit key hashing.');
        const digest=crypto.createHmac('sha256',secret).update(ip).digest('hex');
        const result=await redisIncrement(`wello:rate:${namespace}:${digest}`,windowMs);
        count=result.count;resetAt=now+Math.max(0,result.ttl);
      }catch(error){
        console.error('Shared rate-limit store unavailable:',error.message);
        return res.status(503).json({error:'Authentication protection is temporarily unavailable. Please try again shortly.'});
      }
    }else{
      let entry=buckets.get(`${namespace}:${ip}`);
      if(!entry||entry.resetAt<=now)entry={count:0,resetAt:now+windowMs};
      entry.count+=1;buckets.set(`${namespace}:${ip}`,entry);count=entry.count;resetAt=entry.resetAt;
      if(buckets.size>5000)for(const[key,bucket]of buckets)if(bucket.resetAt<=now)buckets.delete(key);
    }
    res.setHeader('RateLimit-Limit',String(max));
    res.setHeader('RateLimit-Remaining',String(Math.max(0,max-count)));
    res.setHeader('RateLimit-Reset',String(Math.ceil(resetAt/1000)));
    if(count>max){res.setHeader('Retry-After',String(Math.max(1,Math.ceil((resetAt-now)/1000))));return res.status(429).json({error:message});}
    next();
  };
}

ipRateLimit.redisPing = redisPing;
module.exports=ipRateLimit;

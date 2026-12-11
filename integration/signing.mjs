export const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export const decode=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export const validEncoded=(x,limit)=>typeof x==='string'&&x.length<=limit&&/^[A-Za-z0-9_-]+$/.test(x);
export const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),
 b=>b.toString(16).padStart(2,'0')).join('');
export const signedMessage=(id,ts,nonce,hash)=>new TextEncoder().encode(['VITA365-PWA-v1',id,ts,nonce,hash].join('\n'));
export async function signDevice(device,body,ts=Date.now(),nonce=crypto.randomUUID()){
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},device.privateKey,signedMessage(device.id,ts,nonce,await sha(body)));
 return {id:device.id,ts,nonce,signature:encode(signature),body};
}

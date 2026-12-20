const $=id=>document.getElementById(id);
chrome.storage.local.get('key').then(({key})=>{if(key)$('key').value=key});
$('clip').onclick=async()=>{
 const key=$('key').value.trim(); await chrome.storage.local.set({key});
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({title:document.title,url:location.href,selection:String(getSelection()||''),text:document.body.innerText.slice(0,20000)})});
 const r=await fetch('https://mindferry.boetha.com/api/library/clip',{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({url:result.url})});
 $('msg').textContent=r.ok?'Clipped to inbox.':'Failed: '+r.status;
};

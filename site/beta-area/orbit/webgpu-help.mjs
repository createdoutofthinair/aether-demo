export async function checkGraphics(){
 const simulated=new URLSearchParams(location.search).get('webgpu')==='off'
 if(simulated)return graphicsHelp('Preview mode · WebGPU is simulated as unavailable.')
 if(!isSecureContext)return graphicsHelp('This connection is insecure. Open the HTTPS version of this site or use localhost for local previews.')
 if(!navigator.gpu)return graphicsHelp('This browser does not expose WebGPU. Orbit needs it to render the room.')
 try{
   const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
   if(adapter)return adapter
 }catch(e){console.warn(e)}
 graphicsHelp('Your browser supports WebGPU but could not find a compatible graphics adapter.')
}

export function graphicsHelp(reason='The browser could not start a WebGPU device. Close other graphics apps and try again.'){
 const ua=navigator.userAgent
 const current=/Edg/.test(ua)?'Edge':/Firefox|FxiOS/.test(ua)?'Firefox':/Chrome|Chromium|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'Chrome'
 const guides={
   Edge:['edge://settings/system','Turn on “Use graphics acceleration when available” under System, then restart Edge.','https://learn.microsoft.com/en-us/troubleshoot/microsoft-edge/development/video-playback-issues'],
   Chrome:['chrome://settings/system','Turn on “Use graphics acceleration when available” and relaunch Chrome.','https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips'],
   Firefox:['about:preferences#general','Under Performance, clear “Use recommended performance settings” and enable hardware acceleration if available. Restart Firefox.','https://support.mozilla.org/en-US/kb/performance-settings'],
   Safari:['','Install the latest system update for your Mac, iPhone or iPad. Safari 26 introduced WebGPU on supported devices.','https://webkit.org/blog/17333/webkit-features-in-safari-26-0/']
 }
 document.title='WebGPU setup · AETHER'
 const host=document.createElement('main')
 document.body.replaceChildren(host)
 const root=host.attachShadow({mode:'open'})
 root.innerHTML=`
 <style>
 :host{position:fixed;inset:0;overflow:auto;display:flex;background:radial-gradient(ellipse 96% 60% at 50% 140%,#071427 92%,#326697 97%,#aceaff 98%,#245389 99%,transparent),radial-gradient(ellipse at top,#193956,#050c18 80%);color:#eff8ff;font:15px/1.55 system-ui;user-select:text}
 article{margin:auto;width:min(520px,86vw);padding:36px 0 64px}
 header{display:flex;align-items:center;gap:14px;font-size:12px;letter-spacing:.3em;font-weight:650;color:#abe0ff}
 h1{font-size:clamp(28px,6vw,40px);line-height:1.13;letter-spacing:-.04em;margin:24px 0 12px}
 p{color:#bed1e3;margin:0 0 20px}
 section{background:#0d1d30e6;border:1px solid #ffffff24;border-radius:20px;padding:20px;box-shadow:0 16px 50px #0003}
 label{display:flex;align-items:center;justify-content:space-between;font-weight:600;gap:8px}
 select,button{font:inherit;border:1px solid #ffffff38;background:#19324c;color:white;border-radius:12px;padding:8px 12px;cursor:pointer}
 code{display:block;overflow-wrap:anywhere;user-select:all;color:#daf1ff;margin-top:8px}
 a{color:#a7dfff;text-underline-offset:4px}
 footer{margin-top:20px;display:flex;align-items:center;gap:22px;flex-wrap:wrap}
 button{background:#ace0ff;color:#081a2b;font-weight:650;padding:11px 22px;border-radius:24px}
 button:hover{background:white}
 </style>
 <article><header><svg width="48" height="38" viewBox="0 0 48 38" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="24" cy="19" r="15"/><ellipse cx="24" cy="19" rx="24" ry="6" transform="rotate(-27 24 19)"/></svg>AETHER</header>
 <h1>WebGPU is unavailable</h1><p id="reason"></p>
 <section><label>Browser setup<select aria-label="Browser">${Object.keys(guides).map(b=>`<option>${b}</option>`).join('')}</select></label>
 <ol aria-live="polite"></ol><a id="help" target="_blank" rel="noopener"></a></section>
 <footer><button>Try again</button><a href="https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API#browser_compatibility" target="_blank" rel="noopener">Check compatibility ↗</a></footer></article>`
 const get=s=>root.querySelector(s),select=get('select')
 get('#reason').textContent=reason
 select.value=current
 select.onchange=()=>{
   const [address,steps,url]=guides[select.value]
   get('ol').innerHTML=`<li>Update your browser and graphics drivers.</li>${address?`<li>On desktop, paste this into the address bar and press Enter.<code>${address}</code></li>`:''}<li>${steps}</li>`
   get('#help').href=url
   get('#help').textContent=select.value+' support ↗'
 }
 select.onchange()
 get('button').onclick=()=>{
   const url=new URL(location.href)
   url.searchParams.delete('webgpu')
   location.replace(url.href)
 }
}

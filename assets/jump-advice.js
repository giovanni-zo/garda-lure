/* Garda Lure: on narrow screens the advice sits below a long form; this button jumps to it. */
(function(){
'use strict';
const controls=document.querySelector('.controls'),target=document.getElementById('simpleRecommendations');
if(!controls||!target||!('IntersectionObserver' in window))return;
const btn=document.createElement('button');
btn.type='button';btn.id='jumpAdvice';btn.className='jump-advice';btn.hidden=true;
btn.innerHTML='<span>Vedi i consigli</span><strong id="jumpAdviceTop"></strong><span aria-hidden="true">↓</span>';
document.body.appendChild(btn);
const top=()=>{const h=document.querySelector('#simpleChoices .simple-choice h3');document.getElementById('jumpAdviceTop').textContent=h?h.textContent.trim():'';};
new MutationObserver(top).observe(document.getElementById('simpleChoices')||target,{childList:true,subtree:true});top();
let formVisible=false,adviceVisible=false;
const update=()=>{btn.hidden=!(formVisible&&!adviceVisible&&controls.offsetParent!==null);};
new IntersectionObserver(e=>{formVisible=e[0].isIntersecting;update();}).observe(controls);
new IntersectionObserver(e=>{adviceVisible=e[0].isIntersecting;update();},{rootMargin:'0px 0px -35% 0px'}).observe(target);
btn.addEventListener('click',()=>{target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});const h=target.querySelector('h2');if(h){h.tabIndex=-1;h.focus({preventScroll:true});}});
})();

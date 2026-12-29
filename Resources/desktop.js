'use strict';
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const ratio = devicePixelRatio;
canvas.width = canvas.height = 300 * ratio;
ctx.scale(ratio, ratio);
let dog, last, frame, reported, useRig=true, festive=false, breed, scale;
function chooseRenderer(skin) {
    festive = skin===3;
    if (useRig===(skin!==0)) return;
    stopDog();
    useRig=skin!==0;
}
let frameCount = 0, started = 0, worst = 0;
// The macOS low-power toggle caps drawing even if the display schedules
// requestAnimationFrame at its native refresh rate.
let limited = false, nextDraw = 0;
function setLowPower(enabled) {
    limited = enabled;
    nextDraw = frameCount = started = worst = 0;
}
function tick(now) {
    if (limited) {
        if (now + 2 < nextDraw) {
            frame = requestAnimationFrame(tick);
            return;
        }
        const interval = 1000 / 60;
        if (!nextDraw || now - nextDraw > interval) nextDraw = now;
        nextDraw += interval;
    }
    if (!started) started = now;
    if (now > started + 500) {
        frameCount++;
        worst = Math.max(worst,now-last);
        if (now > started+3500) {
            webkit.messageHandlers.status.postMessage("fps "+(1000*frameCount/(now-started-500)).toFixed(1)+" worstMs "+worst.toFixed(1));
            started = frameCount = worst = 0;
        }
    }
    const dt = Math.min(.05, Math.max(.001, (now-last)/1000));
    last = now;
    if (!useRig && !sheets) {
        frame=requestAnimationFrame(tick);
        return;
    }
    const state=dog.step(dt,now,innerWidth,innerHeight);
    const d=useRig ? state : dog;
    const x=Math.round(d.x)-150, y=Math.round(d.y)-175;
    canvas.style.transform = 'translate3d('+x+'px,'+y+'px,0)';
    ctx.clearRect(0,0,300,300);
    ctx.save();
    ctx.translate(d.x-x,d.y-y);
    if (useRig) {
        drawFourDogs(ctx,state.pose,{scale:state.scale,timeSec:now/1000,festive});
    } else {
        ctx.scale(state.facing*scale,scale);
        drawDog(ctx,breed,state);
    }
    ctx.restore();
    if (!reported) {
        reported = true;
        webkit.messageHandlers.status.postMessage('drawn');
    }
    frame = requestAnimationFrame(tick);
}

function input(x,y,index,size,action,dx,dy) {
    const now=performance.now();
    breed=index;
    scale=size;
    if (!useRig && breed!==requestedBreed) {
        loadFur(breed).catch(()=>webkit.messageHandlers.status.postMessage('无法载入毛绒图集'));
    }
    if (!dog) {
        dog=useRig ? new DogRig(x,y,scale,breed,innerWidth,innerHeight)
                   : new Puppy(x,y,innerWidth,now);
        last=now-16;
        frame=requestAnimationFrame(tick);
    }
    dog.input(x,y,breed,scale,action,dx,dy,now);
}

function stopDog() {
    nextDraw = frameCount = started = worst = 0;
    cancelAnimationFrame(frame);
    dog=null;
    loadFur(-1);
    ctx.clearRect(0,0,300,300);
}
window.onerror = message => webkit.messageHandlers.status.postMessage(String(message));
webkit.messageHandlers.status.postMessage("ready");

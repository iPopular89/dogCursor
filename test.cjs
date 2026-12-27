const assert = require('node:assert/strict');
const vm = require('node:vm');
const Puppy = vm.runInNewContext(require('node:fs').readFileSync(__dirname+'/Resources/motion.js','utf8')+';Puppy');
for (const hz of [30,60,120,144]) {
    function trace(path,seconds=1) {
        const d = new Puppy(500,400,1200,0);
        for (let i=0;i<=hz*seconds;i++) {
            const t=i/hz;
            const [x,y,action='',dx=0,dy=0]=path(t);
            d.input(x,y,1,.78,action,dx,dy,t*1000);
            d.step(1/hz,t*1000,1200,800);
        }
        return d;
    }
    for (const sign of [1,-1]) {
        const circle = trace(t=>[500+90*Math.cos(6.28*t),400+sign*90*Math.sin(6.28*t)]);
        assert.equal(circle.action,'circle');
        assert.equal(circle.sign,sign);
    }
    assert.equal(trace(t=>[500+90*Math.sin(15*t),400]).action,'shake');
    assert.equal(trace(t=>[500+350*t,400+100*t]).action,'');
    assert.equal(trace(t=>[500,400,'scroll',0,10]).action,'bound');
    const drag=trace(t=>[500+Math.min(t,.5)*500,400,'drag']);
    const step=ms=>drag.step(1/hz,ms,1200,800);
    assert.equal(step(1020).pose,6);
    drag.input(750,400,1,.78,'drop',0,0,1100);
    for (let t=1100;t<1800;t+=1000/hz) step(t);
    assert.equal(step(1800).fx,'heart');
    const d=trace(t=>[500,400]);
    for (const [ms,pose] of [[3000,5],[4000,0],[5200,4],[8500,6],[12000,7],[18000,3]]) {
        assert.equal(d.step(1/hz,ms,1200,800).pose,pose);
    }
    d.input(800,300,0,1,'',0,0,18100);
    assert.ok(d.step(1/hz,18100,1200,800).pose>=8);
    console.log(hz,'Hz OK');
}

// Compare the same stop, pivot and jump at different display rates.
function sample(hz) {
    const d=new Puppy(700,420,1440,0);
    const result=[];
    for (let i=0;i<=hz*3;i++) {
        const t=i/hz, now=t*1000;
        if (t<=1) d.input(700-400*t,420,0,1,'',0,0,now);
        if (i===2*hz) d.input(300,420,0,1,'left',0,0,now);
        const state=d.step(1/hz,now,1440,900);
        assert.ok(state.rest>=0 && state.rest<=1);
        assert.ok(state.mix>=0 && state.mix<=1 && Number.isFinite(state.hop));
        if (i%(hz/2)===0) result.push(d.x);
    }
    assert.equal(d.facing,-1);
    assert.ok(d.gait<.001 && d.lift<.01);
    return result;
}
const baseline=sample(144);
for (const hz of [30,60,120]) {
    sample(hz).forEach((x,i)=>assert.ok(Math.abs(x-baseline[i])<9));
}

// Drive the packaged canine controller through a turn, interrupted spin,
// drag, and release. Exercise all coats, including sharp reversals.
const fs=require('node:fs');
const env=vm.createContext({});
for (const file of ['cat','motion','rig']) {
    vm.runInContext(fs.readFileSync(__dirname+'/Resources/'+file+'.js','utf8'),env);
}
const DogRig=vm.runInContext('DogRig',env);
for (const hz of [30,60,120,144]) {
    for(let breed=0;breed<4;breed++) {
        const scale=[.55,.78,1.16,.78][breed];
        const dog=new DogRig(500,350,scale,breed,1440,900);
        const directions=new Set();
        let prev;
        for(let i=0;i<=hz*5;i++){
            const t=i/hz, now=t*1000;
            const drag=t>=2 && t<4;
            const x=t<2?500+110*Math.cos(4*t):550+200*Math.sin(4*t);
            const y=t<2?350+110*Math.sin(4*t):400+140*Math.cos(4*t);
            if(i===2*hz-1) dog.controller.trigger('spinFall');
            dog.input(x,y,breed,scale,drag?'drag':i===4*hz?'drop':'',0,0,now);
            const p=dog.step(1/hz,now);
            assert.ok(Number.isFinite(p.x+p.y+p.pose.root.yaw));
            if(drag) {
                if(t>=2.1) assert.ok(p.grip?.on,[hz,breed,i,p.state,dog.held,dog.controller.state].join(","));
                if(t>2.5) assert.ok(p.grip?.g>.98);
                const yaw=p.pose.root.yaw;
                directions.add(Math.round(4*Math.atan2(Math.sin(yaw),Math.cos(yaw))/Math.PI));
                if(prev!==undefined){
                    const delta=Math.atan2(Math.sin(yaw-prev),Math.cos(yaw-prev));
                    assert.ok(Math.abs(delta)<1.1,'abrupt yaw change');
                }
                prev=yaw;
            }
            if (t>4.5) assert.ok(!p.grip?.on);
        }
        assert.ok(directions.size>=6);
    }
    console.log(hz,'Hz canine IK OK');
}

// Check settled screen-space clearance in eight directions, at rest and
// near screen edges. The actual bone/bowl coordinate must remain untouched.
for(const scale of [.55,.78,1.16]) for(const drag of [false,true]) {
    for(let i=0;i<8;i++) {
        const angle=i*Math.PI/4;
        const dog=new DogRig(720,450,scale,0,1440,900);
        for(let frame=0;frame<230;frame++){
            const now=frame*1000/60;
            const travel=Math.min(frame,120)*2;
            const x=720+travel*Math.cos(angle), y=450+travel*Math.sin(angle);
            if(frame<=120) dog.input(x,y,0,scale,drag?'drag':'',0,0,now);
            const p=dog.step(1/60,now);
            if(frame===115 || frame===229) {
                const separation=Math.hypot(p.x-x,p.y-32*p.scale-y);
                assert.ok(separation>=(drag?24:30)+49*p.scale,[scale,drag,i,frame,separation].join(','));
                assert.ok(Math.hypot(p.hotspot.x-x,p.hotspot.y-y)<.01);
            }
        }
    }
}
for (const [x,y] of [[1,1],[1439,1],[1,899],[1439,899],[720,1],[720,899],[1,450],[1439,450]]) {
    const dog=new DogRig(x,y,1.16,1,1440,900);
    for(let i=0;i<200;i++){
        const now=i*1000/60;
        if(i===0 || i===90) dog.input(x,y,1,1.16,i?'drop':'drag',0,0,now);
        const p=dog.step(1/60,now);
        if(i===80 || i===190) {
            const dist=Math.hypot(p.x-x,p.y-32*p.scale-y);
            assert.ok(dist>=73,[x,y,i,dist].join(','));
        }
    }
}
console.log('Pointer clearance OK');

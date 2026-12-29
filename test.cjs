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

// 连续跑动应跨越原始四帧边界而不重置动作过渡，停步时保留最后的步态相位。
for (const hz of [30,60,120,144]) {
    const dog=new Puppy(500,400,2000,0);
    const phases=new Set();
    let lastStride,stopped=false;
    for(let i=0;i<2*hz;i++){
        const now=i*1000/hz;
        dog.input(500+Math.min(1,i/hz)*450,400,0,.78,'',0,0,now);
        const state=dog.step(1/hz,now,2000,800);
        if (i>hz/3 && i<hz) {
            assert.equal(state.mix,1);
            assert.ok(state.stride>=0 && state.stride<1);
            phases.add(Math.floor(state.stride*24));
        }
        if (lastStride!=null && state.stride==null) {
            assert.equal(state.fromStride,lastStride);
            stopped=true;
        }
        lastStride=state.stride;
    }
    assert.ok(phases.size>8 && stopped);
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
// drag, and release. Exercise sharp reversals with every saved fur breed index.
const fs=require('node:fs');
const env=vm.createContext({});
// 按应用实际加载顺序执行，避免测试与页面的模块列表不同步。
const breedIds=['corgi','husky','collie','golden'];
const html=fs.readFileSync(__dirname+'/Resources/index.html','utf8');
for (const [,file] of html.matchAll(/<script src="([^"]+)\.js"><\/script>/g)) {
    if (file==='desktop') break;
    if (file==='dog') continue; // 毛绒图集依赖浏览器 DOM，此处只测骨架。
    vm.runInContext(fs.readFileSync(__dirname+'/Resources/'+file+'.js','utf8'),env);
}
const DogRig=vm.runInContext('DogRig',env);
// 切换菜单犬种时，同一实例应立即切换毛色和耳形，同时保留原控制器。
{
    const dog=new DogRig(500,350,.78,0,1440,900);
    const controller=dog.controller;
    const earShapes=new Set();
    for(const breed of [1,2,3,0]){
        dog.input(500,350,breed,.78,'',0,0,1000);
        assert.equal(env.CatRig.coat,breedIds[breed]);
        assert.equal(env.CatRig.animal,breedIds[breed]);
        const model=env.CatRig.ANIMALS[env.CatRig.animal];
        assert.equal(model.kind,'dog');
        const skeleton=env.CatRig.solve(env.CatPose.rest());
        earShapes.add(JSON.stringify(skeleton.earL.tip));
        assert.ok(Number.isFinite(skeleton.head.x+skeleton.legFL.paw.y));
        assert.equal(dog.controller,controller);
    }
    assert.equal(earShapes.size,4);
    for(let frame=0;frame<120;frame++) {
        const state=dog.step(1/60,1000+frame*1000/60);
        if(frame>90 && state.state==='idle') assert.equal(state.pose.mouth.open,0);
    }
}
for (const hz of [30,60,120,144]) {
    for(let breed=0;breed<4;breed++) {
        const scale=[.55,.78,1.16,.78][breed];
        const dog=new DogRig(500,350,scale,breed,1440,900);
        assert.equal(env.CatRig.coat,breedIds[breed]);
        assert.equal(env.CatClips.animal,'dog');
        assert.equal(env.CatRig.ANIMALS[breedIds[breed]].dim.tailLen,[14,37,43,40][breed]);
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

// 四种 Q 版犬的同侧前后爪应留出两只脚掌的空间，摆腿修正不能带动着地爪。
for (const gait of ['walk','run']) {
    const clips=env.CatClips;
    clips.animal='cat';
    const base=Array.from({length:120},(_,i)=>clips.clips[gait].pose(i/120,{}));
    for (let breed=0;breed<breedIds.length;breed++) {
        new DogRig(500,350,.78,breed,1440,900);
        for (const [frame,original] of base.entries()) {
            const pose=clips.clips[gait].pose(frame/120,{});
            for (const side of ['L','R']) {
                assert.ok(pose['legF'+side].z-pose['legB'+side].z>=14.99,
                    [breedIds[breed],gait,frame,side].join(' '));
                for (const name of ['legF'+side,'legB'+side]) {
                    const paw=pose[name], target=original[name];
                    if (target.y===0) assert.deepEqual(paw,target);
                    else {
                        assert.ok(paw.y>0 && paw.y<target.y);
                        assert.ok(Math.abs(paw.x)>=Math.abs(target.x));
                    }
                }
            }
        }
    }
}
console.log('Paw clearance and planted feet OK');

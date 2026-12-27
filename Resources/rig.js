'use strict';

// The upstream MIT bundle includes a canine skeleton, gait clips and IK.
// Keep its dog animation key so CatClips selects the canine adaptations.
const canine=CatRig.ANIMALS.dog;
canine.dim.outline=2.4;
canine.head=1.01;
canine.dim.eyeAz=.49;
canine.dim.eyeR=5.3;
canine.dim.eyeW=1;
const floppy=canine.ears, paintDog=canine.paint;
const breeds=[
    {id:'corgi',fur:'#E68A32',rim:'#AF5923',tan:'#FFF4DA',eye:'#B96B36',tail:14},
    {id:'husky',fur:'#59687D',rim:'#33445F',tan:'#F6FBFF',eye:'#7DD6FF',tail:37},
    {id:'collie',fur:'#272838',rim:'#151421',ear:'#191822',tan:'#FFFAF1',eye:'#E2A25D',tail:43},
    {id:'golden',fur:'#F4B549',rim:'#BB7026',ear:'#C47625',tan:'#FFE3A2',eye:'#99532B',tail:40}
];
for (const b of breeds) CatRig.COATS[b.id]={...CatRig.COATS.dog,ear:null,...b};

let selected=-1;
function selectDog(index) {
    if (selected===index) return;
    selected=index;
    const b=breeds[index];
    CatRig.coat=b.id;
    CatClips.animal='dog';
    canine.dim.tailLen=b.tail;
    canine.dim.tailR0=index===0?6:5.3;
    canine.dim.tailR1=index===0?5:3.3;
    canine.ears=index<2?upright:floppy;
}

// Ear sections are in head space, ordered from tip to base.
function upright(side,ear,hi) {
    const round=selected===0, count=hi?14:8;
    const sweep=ear.pitch*.5;
    return Array.from({length:count},(_,i)=>{
        const t=1-i/(count-1);
        const r=round?Math.sqrt(1-t*t*.94):1-.81*t;
        return {x:side*(13+t*((round?10:6)+ear.splay*3)),
            y:11+t*(round?21:18)*Math.cos(sweep),z:-2-15*t*Math.sin(sweep),
            hw:10*r,hh:3.2,th:5*r,a:0,b:side*.23};
    });
}

// Project each patch on the skull. Back-facing polygons are culled and the
// rig clips the paint to the dog's outline before drawing its eyes and nose.
canine.paint=function(ctx,rig,pose,api,opts) {
    paintDog(ctx,rig,pose,api,opts);
    const coat=opts.coat;
    if (selected===3) return;
    function patch(points) {
        const path=new Path2D();
        for (const [x,y] of points) {
            const z=21*Math.sqrt(Math.max(0,1-(x/25.2)**2-(y/21.3)**2));
            const p=api.project(api.hp(rig,x,y,z));
            if (p.depth<api.project(rig.head).depth+1 ||
                api.depthAt(p.x,p.y,1<<api.SKULL)>p.depth+4) return;
            path.lineTo(p.x,p.y);
        }
        path.closePath();
        ctx.fillStyle=coat.tan;
        ctx.fill(path);
    }
    patch([[-8,-4],[-3,5],[-2,15],[0,18],[2,15],[3,5],[8,-4]]);
    if (selected===1) {
        for (const s of [-1,1]) patch([[s*2,0],[s*5,9],[s*10,13],[s*16,9],[s*17,1],[s*12,-5],[s*4,-5]]);
    }
};

// Paint the catchlights on the projected eye surface. The same visibility
// test as the rig prevents the far eye showing through an ear or muzzle.
canine.face=function(ctx,rig,pose,api,{coat}) {
    const e=pose.eyes;
    if (e.dizzy>.5 || e.happy>.5 || e.open<.55) return;
    for (const side of [-1,1]) {
        const at=api.decal(rig,side*canine.dim.eyeAz+clamp(e.lookX,-1,1)*.09,
                          canine.dim.eyeEl+clamp(e.lookY,-1,1)*.09);
        const center=at(0,0);
        if (!center.ok) continue;
        ctx.globalAlpha=ease((center.f-.12)/.35)*ease((e.open-.55)/.4);
        function spot(x,y,rx,ry,color) {
            const path=new Path2D();
            for (let k=0;k<16;k++) {
                const a=k*tau/16;
                const p=at(x+rx*Math.cos(a),y+ry*Math.sin(a));
                if (!p.ok) return;
                path.lineTo(p.u,p.v);
            }
            path.closePath();
            ctx.fillStyle=color;
            ctx.fill(path);
        }
        spot(0,-2.6,3.5,1.7,coat.eye);
        spot(0,0,4,3.5,'#211924');
        spot(-1.6,1.8,1.65,1.6,'#ffffff');
        spot(1.8,-1.6,.7,.7,'#FFF1CF');
        spot(side*4,-7,3.4,1.5,'#FF9B8880');
        if (selected===0 || selected===2) spot(side*1.5,8,2.8,1.3,'#FFD298');
    }
};

class DogRig {
    constructor(x,y,scale,breed,width,height) {
        selectDog(breed);
        this.controller=CatController.create({x,y,scale:scale*.88});
        this.width=width;
        this.height=height;
        this.mouse={x,y};
        this.lastMove=-Infinity;
        this.interest=0;
        this.gaze=0;
        this.nod=0;
        this.tilt=0;
        this.side=1;
        this.nextBlink=0;
        this.blink=-Infinity;
        this.wagPhase=0;
        this.offsetX=0;
        this.offsetY=0;
        this.controller.setBounds(width,height);
        this.held=false;
        this.lastAction=0;
        this.trail=new Trail();
    }

    input(x,y,breed,scale,action,dx,dy,now) {
        selectDog(breed);
        const c=this.controller;
        scale*=.88;
        c.setScale(scale);
        const travel=Math.hypot(x-this.mouse.x,y-this.mouse.y);
        if (travel>=2 || action) {
            if (now-this.lastMove>550) this.side=x<this.mouse.x?-1:1;
            this.lastMove=now;
            this.mouse={x,y};
        }
        c.pointerMove(x,y,now);
        if (action) this.trail.points.length=0;
        if (action==='drag') {
            if (!this.held) {
                this.released=0;
                if (c.state==='spinFall') c.trigger('idle');
                this.held=c.grab({height:14/scale,dy:10});
            }
        } else if (action==='drop') {
            c.drop();
            this.held=false;
            this.released=now;
        } else if (action==='scroll') c.scroll(dx,dy,now);
        else if (action) c.press(action,x,y,now);
        else if (now>this.lastAction+1200) {
            const gesture=this.trail.add(x,y,now);
            if (gesture?.name==='circle') {
                c.trigger('spinFall');
                this.lastAction=now;
                this.trail.points.length=0;
            }
        }
    }

    express(p,dt,now) {
        const {head,eyes,root,tail,mouth,earL,earR}=p.pose;
        const attentive=['idle','walk','run','sit','stretch'].includes(p.state);
        const track=(v,target,rate)=>v+(target-v)*(1-Math.exp(-rate*dt));
        const idle=now-this.lastMove;
        const time=now/1000;
        const excited=this.held || idle<240 || now-this.released<780;
        this.interest=track(this.interest,attentive?(excited?1:.4):0,8);
        this.wagPhase=(this.wagPhase+dt*(7+7*this.interest))%tau;
        if (!this.nextBlink) this.nextBlink=now+1650;
        if (now>=this.nextBlink && attentive) {
            this.blink=now;
            this.nextBlink=now+2400+1200*Math.random();
        }
        const blink=clamp((now-this.blink)/145,0,1);
        eyes.open*=1-Math.sin(Math.PI*blink)**2;

        // Track the pointer in the dog's local frame, with a quicker eye
        // response than neck rotation. Let sleep and trick clips take over.
        const dx=p.hotspot.x-p.x, dy=p.hotspot.y-p.y;
        const az=Math.atan2(dx,dy/Math.sin(CatRig.ELEVATION));
        const off=az-root.yaw-head.yaw;
        const lateral=Math.sin(off)*this.interest;
        this.gaze=track(this.gaze,lateral,30);
        this.nod=track(this.nod,lateral,10);
        const curious=ease((idle-240)/300)*(1-ease((idle-960)/550));
        this.tilt=track(this.tilt,attentive && !this.held?curious*this.side:0,9);
        if (!attentive) return;
        eyes.lookX=clamp(eyes.lookX+.85*this.gaze,-1,1);
        eyes.lookY=clamp(eyes.lookY+.22*this.interest,-1,1);
        head.yaw+=.24*this.nod;
        head.roll+=.26*this.tilt;
        head.pitch-=.12*this.interest+.09*Math.abs(this.tilt);
        earL.splay+=.22*this.tilt;
        earR.splay-=.22*this.tilt;
        tail.side+=.27*this.interest*Math.sin(this.wagPhase);
        const pant=.27+.035*Math.sin(time*10);
        mouth.open=Math.min(.37,Math.max(mouth.open,pant*this.interest));
    }

    step(dt,now) {
        const p=this.controller.update(dt,now);
        const pose=p.pose;
        this.express(p,dt,now);
        if (selected===1) pose.tail.curlUp+=1.05;
        if (selected===2) {
            pose.earL.pitch*=.62;
            pose.earR.pitch*=.62;
        }
        if (this.released && now-this.released<850) {
            pose.fx.hearts=Math.sin(Math.PI*(now-this.released)/850);
        }
        return this.spaceFromPointer(p,dt);
    }

    spaceFromPointer(p,dt) {
        // Measure from the centre of the dog, not its ground contact.
        // Keep the native hotspot fixed, even when dragging a window.
        const s=p.scale, h=p.hotspot;
        const cx=p.x, cy=p.y-32*s;
        const dx=cx-h.x, dy=cy-h.y;
        const distance=Math.hypot(dx,dy);
        const radius=this.held ? 28+54*s : 34+58*s;

        // The foreshortened vertical axis can put the pointer directly over
        // the dog. Use its heading to choose the trailing side in that case.
        const yaw=p.pose.root.yaw;
        const trailX=p.x-h.x, trailY=p.y-h.y-(this.held?10:0);
        let angle=Math.hypot(trailX,trailY)>9
            ? Math.atan2(trailY,trailX) : Math.atan2(-Math.cos(yaw),-Math.sin(yaw));
        const left=41*s, right=this.width-left;
        const top=54*s, bottom=this.height-45*s;
        if (distance<radius) {
            // If the preferred position would clip at an edge, slide along
            // the clearance circle to the closest available direction.
            const fits=a=>{
                const x=h.x+radius*Math.cos(a), y=h.y+radius*Math.sin(a);
                return x>=left && x<=right && y>=top && y<=bottom;
            };
            if (!fits(angle)) {
                for (let i=1;i<=24;i++) {
                    const delta=i*Math.PI/24;
                    if (fits(angle+delta)) { angle+=delta; break; }
                    if (fits(angle-delta)) { angle-=delta; break; }
                }
            }
        }
        let ox=0,oy=0;
        if (distance<radius) {
            const weight=ease((radius-distance)/18);
            ox=(radius*Math.cos(angle)-dx)*weight;
            oy=(radius*Math.sin(angle)-dy)*weight;
        }
        const blend=1-Math.exp(-dt*(this.held?21:16));
        this.offsetX+=(ox-this.offsetX)*blend;
        this.offsetY+=(oy-this.offsetY)*blend;
        return {...p,x:clamp(cx+this.offsetX,left,right),
            y:clamp(cy+this.offsetY,top,bottom)+32*s};
    }
}

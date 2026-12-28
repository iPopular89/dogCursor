'use strict';
const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
const ease = x => { x=clamp(x,0,1); return x*x*(3-2*x); };
const tau = 2*Math.PI;

// Use spatial samples so the gesture thresholds are independent of refresh rate.
class Trail {
    points = [];
    add(x,y,t) {
        const p = this.points;
        const last = p.at(-1);
        if (last && t-last.t>240) p.length = 0;
        else if (last && Math.hypot(x-last.x,y-last.y)<5) return;
        p.push({x,y,t});
        while (t-p[0].t>1550 || p.length>160) p.shift();
        if (p.length<4) return;
        let left=x,right=x,top=y,bottom=y,length=0,area=0;
        for (let i=p.length-2;i>=0;i--) {
            const a=p[i], b=p[i+1];
            left=Math.min(left,a.x); right=Math.max(right,a.x);
            top=Math.min(top,a.y); bottom=Math.max(bottom,a.y);
            length+=Math.hypot(b.x-a.x,b.y-a.y);
            area+=(a.x-x)*(b.y-y)-(a.y-y)*(b.x-x);
            const w=right-left,h=bottom-top,span=Math.max(w,h);
            if (Math.min(w,h)>45 && Math.min(w,h)>.52*span && t-a.t>180 &&
                Math.hypot(x-a.x,y-a.y)<.32*span && Math.abs(area)>1.1*w*h &&
                length<4.4*span) return {name:'circle',dir:Math.sign(area)};
            if (t-a.t<850 && span>55 && Math.min(w,h)<span*.3 &&
                length>3.1*span && length>200) return {name:'shake'};
        }
    }
}

class Puppy {
    constructor(x,y,width,now) {
        this.dir=x<width/2 ? -1 : 1;
        Object.assign(this,{x,y,mx:x,my:y,vx:0,vy:0,active:now,held:false,
            stride:0,walking:false,gait:0,pace:0,side:this.dir,facing:this.dir,
            lift:0,lean:0,pivot:0,lastPose:null,trail:new Trail(),cooldown:0,
            action:'',until:0,wheel:0,lastWheel:-Infinity,turn:0,sniff:0});
    }

    play(name,now,duration,dir=1) {
        this.action=name;
        this.start=now;
        this.until=now+duration;
        this.sign=dir;
    }

    input(x,y,breed,scale,action,dx,dy,now) {
        this.breed=breed;
        this.scale=scale;
        const delta=Math.hypot(x-this.mx,y-this.my);
        if (this.held && action==="drag" && delta<2) return;
        if (delta<2 && !action && now-this.active>1000) return;
        this.mx=x; this.my=y;
        this.active=now;
        this.held=action==='drag';
        if (action) this.trail.points.length=0;
        if (this.held) {
            this.action='';
            this.until=0;
        } else if (action==='drop') {
            this.play('treat',now,1060);
        } else if (action==='scroll') {
            if (now-this.lastWheel>200) this.wheel=0;
            this.lastWheel=now;
            this.wheel+=Math.abs(dx)+Math.abs(dy);
            if (now>=this.until) {
                this.play('paw',now,420,Math.sign(dy || dx));
            }
            if (this.wheel>=55 && (now>=this.until || this.action==='paw')) {
                this.play('bound',now,860,Math.sign(dy || dx));
                this.wheel=0;
            }
        } else if (action) {
            if (action==='right') this.play('paw',now,900,-1);
            else if (action==='both') this.play('bow',now,850);
            else this.play('jump',now,450);
        } else if (now>=this.cooldown) {
            const gesture=this.trail.add(x,y,now);
            if (gesture) {
                this.play(gesture.name,now,gesture.name==='circle'?920:800,gesture.dir);
                this.cooldown=now+1300;
                this.trail.points.length=0;
            } else if (delta>6 && ['treat','paw','bow'].includes(this.action)) {
                this.until=0;
            }
        }
    }

    step(dt,now,width,height) {
        const s=this.scale, idle=now-this.active;
        const act=now<this.until ? this.action : '';
        const u=act ? (now-this.start)/(this.until-this.start) : 0;
        const pulse=Math.sin(Math.PI*u);
        // Keep the dog on one side until the pointer has really passed it.
        const gap=52*s+15;
        let face=this.dir;
        if (this.mx<gap+54*s) face=-1;
        else if (this.mx>width-gap-54*s) face=1;
        else if ((this.mx-this.x)*face < -15*s) face=-face;
        if (act!=='circle' && act!=='bound' && face!==this.dir && now>=this.turn) {
            this.dir=face;
            this.turn=now+160;
        }
        // Slide the follow point across the pointer instead of jumping two gaps.
        const follow = (value,target,rate) => value+(target-value)*(1-Math.exp(-dt*rate));
        this.side=follow(this.side,this.dir,13);
        const sniff=(this.held && idle>110) || (act==='treat' && u<.32);
        this.sniff+=((sniff?1:0)-this.sniff)*(1-Math.exp(-dt*12));
        let tx=clamp(this.mx-this.side*(gap-this.sniff*11),51*s,width-51*s);
        let ty=clamp(this.my+(50-39*this.sniff)*s,105*s,height-6*s);
        // A drawn circle sends the puppy around the bone. Keep the path
        // inside the screen even when the user ends a gesture near an edge.
        if (act==='circle') {
            const phase=tau*ease(u)*this.sign;
            tx=clamp(this.mx-this.dir*gap*Math.cos(phase),51*s,width-51*s);
            ty=clamp(ty-this.dir*gap*Math.sin(phase),105*s,height-6*s);
        }
        const distance=Math.hypot(tx-this.x,ty-this.y);
        // Exact critically damped spring with a fixed target over one frame.
        const k=this.held ? 24 : 18;
        const decay=Math.exp(-k*dt);
        for (const axis of ['x','y']) {
            const v='v'+axis;
            const error=this[axis]-(axis==='x'?tx:ty);
            const impulse=this[v]+k*error;
            this[axis]+=error*(decay-1)+impulse*dt*decay;
            this[v]=(this[v]-k*impulse*dt)*decay;
        }
        const speed=Math.hypot(this.vx,this.vy)/s;
        this.walking=speed>(this.walking?14:48) || distance>16*s;
        // Keep phase through short pauses and ease from a walk into a gallop.
        this.gait=follow(this.gait,this.walking?1:0, this.walking?20:13);
        this.pace=follow(this.pace,ease((speed-65)/470),10);
        this.stride=(this.stride+dt*this.gait*(1.75+2.45*this.pace))%1;
        let pose=0,angle=0,hop=0,fx='',stride=null;
        if (sniff && this.sniff>.65 && distance<18*s) {
            pose=6;
            angle=.045*Math.sin(now*.016);
        } else if (this.walking || this.gait>.24) {
            // 整个步态作为一个动作，按时间连续采样，跨过原来的四帧边界不再重启过渡。
            pose=8;
            stride=this.stride;
            hop=this.gait*(2+7*this.pace)*Math.sin(Math.PI*(this.stride+.125))**2;
            angle=.045*Math.sin(tau*this.stride);
        } else if (this.held) {
            pose=5;
            angle=.045*Math.sin(now*.016);
        } else if (idle>15500) {
            pose=3;
            fx='sleep';
        } else if (idle>9800) {
            pose=7;
        } else if (idle>6900 && idle<8400) {
            pose=6;
            angle=.06*Math.sin(now*.012);
        } else if (idle>3900 && idle<5050) {
            pose=4;
            angle=-.095*Math.sin((idle-3900)*.0027);
        } else if (idle>1600 && idle<2500) {
            pose=5;
        } else if (idle<520) pose=8;
        if (act==='jump' || act==='shake') {
            // Crouch, launch, follow a ballistic arc, then settle on the paws.
            const cycle=act==='shake'?(2*u)%1:u;
            const flight=clamp((cycle-.15)/.67,0,1);
            const bounce=4*flight*(1-flight);
            hop=(act==='shake'?17:22)*bounce;
            pose=cycle<.15?5:cycle<.65?1:cycle<.83?10:5;
            angle=(flight-.5)*.28*bounce;
            if (act==='shake') fx='spark';
        } else if (act==='circle') {
            fx='spark';
        } else if (act==='bound') {
            // Wheel response: lean into a play bow, then spring back up.
            pose=u<.38?5:u<.72?1:4;
            angle=this.sign*.14*Math.sin(tau*u);
            hop=12*Math.sin(Math.PI*clamp((u-.33)/.46,0,1));
            fx='spark';
        } else if (act==='paw' || act==='bow') {
            pose=act==='paw'?4:5;
            angle=this.sign*.16*pulse;
        } else if (act==='treat' && distance<40*s) {
            pose=u<.45?6:4;
            if (u>=.45) fx='heart';
        }
        if (pose!==8) stride=null;
        const desired=act==='circle' ? (u>.5?-this.dir:this.dir) : this.dir;
        if (desired!==this.facing && !this.pivot) this.pivot=now+180;
        const pivot=this.pivot?clamp(1-(this.pivot-now)/180,0,1):0;
        if (pivot>=.5) this.facing=desired;
        if (pivot>=1) this.pivot=0;
        const turnWeight=Math.sin(Math.PI*pivot)**2;
        const turnLift=6*turnWeight;
        this.lift=follow(this.lift,hop,36);
        this.lean=follow(this.lean,angle,18);
        // 离开跑步时记住实际的最后一帧，避免停步先跳回起跑姿势。
        if (pose!==this.lastPose || (stride==null)!=(this.lastStride==null)) {
            this.fromStride=this.lastStride;
            this.from=this.lastPose;
            this.lastPose=pose;
            this.changed=now;
            this.duration=this.walking || act ? 90 : 150;
        }
        this.lastStride=stride;
        this.rest=follow(this.rest||0,pose===3 || pose===7 ? 1 : 0,15);
        const mix=this.from==null?1:ease((now-this.changed)/this.duration);
        return {pose,stride,fromStride:this.fromStride,turnWeight,rest:this.rest,from:this.from,mix,angle:this.lean,hop:this.lift+turnLift,
            fx,u,facing:this.facing,time:now/1000};
    }
}

'use strict';
// Keep only the selected breed in memory. A decode may finish after a
// skin switch, so only publish the result if it is still current.
const artBase=new URL('fur/',document.currentScript.src);
const crops=[[0,324],[304,636],[618,940],[934,1254]];
let sheets=null, requestedBreed=-1, loadId=0;
async function loadFur(breed) {
    if (breed===requestedBreed) return;
    const ticket=++loadId;
    requestedBreed=breed;
    sheets=null;
    if (breed<0) return;
    const images=['puppies','actions','stride'].map(name=>{
        const img=new Image();
        img.src=new URL(breed+'-'+name+'.webp',artBase).href;
        return img;
    });
    try {
        await Promise.all(images.map(img=>img.decode()));
        if (ticket===loadId) sheets=images;
    } catch (error) {
        if (ticket===loadId) {
            requestedBreed=-1;
            throw error;
        }
    }
}
// Feet and horizontal centres in atlas pixels for sit, leap, trot and sleep.
const anchors = [
    [[155,294],[471,273],[795,294],[1100,293]],
    [[146,610],[469,579],[791,611],[1097,609]],
    [[144,918],[465,893],[789,923],[1098,920]],
    [[135,1232],[465,1205],[788,1238],[1099,1232]]
];
const actions = [
    [[146,300],[465,303],[780,299],[1099,298]],
    [[135,614],[468,615],[780,613],[1096,609]],
    [[136,925],[468,930],[782,926],[1098,919]],
    [[128,1244],[458,1248],[774,1241],[1096,1239]]
];
const running = [
    [[151,298],[466,268],[788,297],[1103,291]],
    [[149,613],[465,564],[788,611],[1103,605]],
    [[151,926],[464,877],[787,926],[1106,918]],
    [[144,1239],[461,1186],[784,1237],[1098,1221]]
];

// 新图集每行从一个原始姿态过渡到下一个，最后一行回到第一行。
// 开发脚本仍用下方的原图裁剪逻辑，应用只解码补帧后的图集。
const strideSteps=6;
function drawStride(ctx,frame) {
    const atlas=sheets[2];
    const cell=atlas.width/strideSteps;
    ctx.drawImage(atlas,(frame%strideSteps)*cell,Math.floor(frame/strideSteps)*cell,
        cell,cell,-56,-100,112,112);
}

function drawPose(ctx,breed,pose) {
    if (pose>=8) drawStride(ctx,(pose-8)*strideSteps);
    else drawSourcePose(ctx,breed,pose);
}

function drawSourcePose(ctx,breed,pose) {
    const sheet = Math.floor(pose/4), col = pose%4;
    const [cx,feet] = [anchors,actions,running][sheet][breed][col];
    let rows=[0,305,623,935,1254], columns=[0,299,634,937,1254];
    if (sheet===1) {
        rows=col===2?[0,324,635,939,1254]:[0,309,620,939,1254];
        columns=[0,286,623,937,1254];
    }
    const x=columns[col], y=rows[breed];
    const w=columns[col+1]-x, h=rows[breed+1]-y;
    const unit=.33;
    ctx.imageSmoothingQuality='high';
    const img=sheets[sheet], [top,end]=crops[breed];
    const sx=img.width/1254, sy=img.height/(end-top);
    ctx.drawImage(img,x*sx,(y-top)*sy,w*sx,h*sy,(x-cx)*unit,(y-feet)*unit,w*unit,h*unit);
}

// Relative head positions keep the eyes steady as the feet change contact.
const headX=[8,20,18,17,2,14,21,14,17,16,18,16];
const headY=[-56,-46,-50,-30,-57,-38,-25,-45,-51,-47,-48,-44];

function drawDog(ctx,breed,state) {
    const {pose,from,mix,angle,hop,fx,u,time,rest}=state;
    ctx.save();
    const center=43;
    const breath=pose===3?1.25*Math.sin(time*2):pose===0?.7*Math.sin(time*3):0;
    ctx.translate(0,-center-hop);
    ctx.rotate(angle);
    // 转身中点略收窄身体，减少左右镜像切换时头尾的横向跳动。
    ctx.scale(1-0.24*state.turnWeight,1);
    ctx.translate(0,center);
    // 动作间先对齐面部再短暂混合。此时画布已经清空，lighter 对透明像素
    // 做预乘加权，避免普通透明叠画造成身体在过渡中变淡。
    function drawLayer(key,phase,opacity,offsetX,offsetY) {
        if (opacity<=0) return;
        ctx.save();
        ctx.translate(offsetX,offsetY);
        ctx.globalAlpha=opacity;
        if (phase==null) drawPose(ctx,breed,key);
        else {
            const position=phase*4*strideSteps;
            const current=Math.floor(position);
            const fraction=position-current;
            ctx.globalAlpha=opacity*(1-fraction);
            drawStride(ctx,current);
            if (fraction>0) {
                ctx.globalCompositeOperation='lighter';
                ctx.globalAlpha=opacity*fraction;
                drawStride(ctx,(current+1)%(4*strideSteps));
            }
        }
        ctx.restore();
    }
    if (mix<1 && from!=null) {
        const dx=clamp(headX[pose]-headX[from],-12,12);
        const dy=clamp(headY[pose]-headY[from],-16,16);
        const weight=ease((mix-.2)/.6);
        drawLayer(from,state.fromStride,1-weight,dx*mix,dy*mix);
        ctx.globalCompositeOperation='lighter';
        drawLayer(pose,state.stride,weight,dx*(mix-1),dy*(mix-1)-breath*mix);
    } else {
        drawLayer(pose,state.stride,1,0,-breath);
    }
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation='destination-over';
    ctx.fillStyle='rgba(38,24,32,.16)';
    ctx.beginPath();
    ctx.ellipse(0,0,31+12*rest-hop*.4,4,0,0,2*Math.PI);
    ctx.fill();
    ctx.restore();
    if (!fx) return;
    ctx.save();
    ctx.lineWidth=2;
    ctx.strokeStyle='white';
    if (fx==='sleep') {
        ctx.fillStyle='#647ab8';
        ctx.font='bold 16px system-ui';
        for (let i=0;i<2;i++) {
            const phase=(time*.6+i*.5)%1;
            ctx.globalAlpha=Math.sin(phase*Math.PI);
            ctx.strokeText('z',24+12*phase,-58-30*phase);
            ctx.fillText('z',24+12*phase,-58-30*phase);
        }
    } else if (fx==='heart') {
        ctx.translate(30,-88-32*(u-.45));
        ctx.globalAlpha=Math.max(0,Math.sin((u-.45)*Math.PI/.55));
        ctx.fillStyle='#ff5778';
        const heart=new Path2D('M0 8 C-19 -4 -6 -13 0 -6 C6 -13 19 -4 0 8');
        ctx.stroke(heart);
        ctx.fill(heart);
    } else {
        ctx.globalAlpha=Math.sin(Math.PI*u);
        ctx.fillStyle='#ffc348';
        for (const side of [-1,1]) {
            ctx.save();
            ctx.translate(side*(49+10*u),-62-20*u+12*side);
            const star=new Path2D('M0 -9 L2 -2 7 0 2 2 0 9 -2 2 -7 0 -2 -2 Z');
            ctx.stroke(star);
            ctx.fill(star);
            ctx.restore();
        }
    }
    ctx.restore();
}

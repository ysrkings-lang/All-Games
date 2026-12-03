import { useEffect, useRef, useState } from "react";
import { EUROPEAN_WHEEL_ORDER, getNumberColor } from "@/features/roulette/roulette-engine";
interface RouletteWheelProps { spinning: boolean; winningNumber: number | null; spinDurationSec: number; roundNumber?: number | null; }
export function RouletteWheel({ spinning, winningNumber, spinDurationSec, roundNumber }: RouletteWheelProps) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef({ spinning, winningNumber, spinDurationSec });
  const [failed, setFailed] = useState(false);
  useEffect(() => { state.current = { spinning, winningNumber, spinDurationSec }; }, [spinning, winningNumber, spinDurationSec]);
  useEffect(() => {
    let disposed = false, frame = 0;
    let cleanup = () => {};
    void import("three").then(THREE => {
      const container = host.current;
      if (!container || disposed) return;
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setClearColor(0, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);
      renderer.domElement.setAttribute("aria-label", "Three-dimensional European Roulette wheel");
      const css = getComputedStyle(document.documentElement);
      const color = (token: string) => {
        const c = document.createElement("canvas"); c.width = c.height = 1;
        const ctx = c.getContext("2d");
        if (!ctx) return new THREE.Color();
        ctx.fillStyle = css.getPropertyValue(token).trim(); ctx.fillRect(0,0,1,1);
        const pixel = ctx.getImageData(0,0,1,1).data;
        return new THREE.Color((pixel[0] ?? 0)/255, (pixel[1] ?? 0)/255, (pixel[2] ?? 0)/255).convertSRGBToLinear();
      };
      const gold = new THREE.MeshStandardMaterial({ color: color("--primary"), metalness: .85, roughness: .25 });
      const maroon = new THREE.MeshStandardMaterial({ color: color("--secondary"), metalness: .25, roughness: .45 });
      const dark = new THREE.MeshStandardMaterial({ color: color("--roulette-black"), roughness: .5 });
      const ivory = new THREE.MeshStandardMaterial({ color: color("--foreground"), roughness: .22 });
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(color("--foreground"), color("--secondary"), 2.3));
      const light = new THREE.DirectionalLight(color("--foreground"), 4); light.position.set(-4,8,3); scene.add(light);
      const camera = new THREE.PerspectiveCamera(40,1,.1,50); camera.position.set(0,8,7); camera.lookAt(0,0,0);
      const wheel = new THREE.Group(); scene.add(wheel);
      const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(3.35,3.5,.48,96),maroon); cylinder.position.y=-.2; wheel.add(cylinder);
      function ring(radius: number, tube: number, y: number, parent = wheel) {
        const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius,tube,12,120),gold); mesh.rotation.x=Math.PI/2; mesh.position.y=y; parent.add(mesh);
      }
      ring(3.28,.10,.1); ring(2.92,.055,.13); ring(1.9,.08,.14); ring(1.25,.035,.30);
      const step = Math.PI*2/37;
      const labelCanvas = document.createElement("canvas"); labelCanvas.width = labelCanvas.height = 1024;
      const ctx = labelCanvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      const pocketColors = { green: css.getPropertyValue("--roulette-green").trim(), red: css.getPropertyValue("--roulette-red").trim(), black: css.getPropertyValue("--roulette-black").trim() };
      const scale=1024/6.8;
      ctx.translate(512,512);
      EUROPEAN_WHEEL_ORDER.forEach((n,i) => {
        const angle=i*step;
        ctx.save(); ctx.rotate(-angle);
        ctx.beginPath(); ctx.arc(0,0,2.88*scale,Math.PI/2-step/2,Math.PI/2+step/2);
        ctx.arc(0,0,1.96*scale,Math.PI/2+step/2,Math.PI/2-step/2,true); ctx.closePath();
        ctx.fillStyle=pocketColors[getNumberColor(n)]; ctx.fill();
        ctx.strokeStyle=css.getPropertyValue("--primary").trim();ctx.lineWidth=1.8;ctx.stroke();
        ctx.fillStyle=css.getPropertyValue("--foreground").trim();ctx.font="bold 27px Georgia";ctx.textAlign="center";ctx.textBaseline="middle";
        ctx.fillText(String(n),0,2.48*scale);ctx.restore();
      });
      const texture = new THREE.CanvasTexture(labelCanvas); texture.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(6.8,6.8),new THREE.MeshStandardMaterial({map:texture,transparent:true,roughness:.5})); face.rotation.x=-Math.PI/2; face.position.y=.12; wheel.add(face);
      const centre = new THREE.Mesh(new THREE.ConeGeometry(1.88,.6,80),dark);centre.position.y=.4;wheel.add(centre);
      const spindle = new THREE.Mesh(new THREE.CylinderGeometry(.16,.32,.7,32),gold);spindle.position.y=.9;wheel.add(spindle);
      for(let i=0;i<4;i++){const spoke=new THREE.Mesh(new THREE.CylinderGeometry(.045,.045,1.5,12),gold);spoke.rotation.z=Math.PI/2;spoke.rotation.y=i*Math.PI/2;spoke.position.set(Math.cos(i*Math.PI/2)*.6,.8,Math.sin(i*Math.PI/2)*.6);wheel.add(spoke);}
      const ball = new THREE.Mesh(new THREE.SphereGeometry(.095,24,16),ivory);scene.add(ball);
      const resize = () => { const w=container.clientWidth,h=container.clientHeight; renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix(); };
      const observer=new ResizeObserver(resize);observer.observe(container);resize();
      let angle=0, startAngle=0, endAngle=0, ballAngle=Math.PI, started=0, moving=false, lastSpin=false;
      const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      function draw(time: number) {
        if(disposed) return;
        const current=state.current;
        if(current.spinning && !lastSpin && current.winningNumber!==null){
          const idx=EUROPEAN_WHEEL_ORDER.findIndex(n=>n===current.winningNumber);
          startAngle=angle;endAngle=angle+Math.PI*2*5+((Math.PI-idx*step-angle)%(Math.PI*2)+Math.PI*2)%(Math.PI*2);started=time;moving=true;
        }
        lastSpin=current.spinning;
        if(moving){const t=Math.min(1,(time-started)/(current.spinDurationSec*1000));const ease=1-Math.pow(1-t,4);angle=startAngle+(endAngle-startAngle)*(reduced?1:ease);ballAngle=Math.PI-Math.PI*2*7*(reduced?1:ease);if(t>=1){moving=false;ballAngle=Math.PI;}}
        wheel.rotation.y=angle;
        const t=moving?Math.min(1,(time-started)/(current.spinDurationSec*1000)):1;
        const radius=moving?3.08-(.42*Math.pow(t,3)):2.66;
        ball.position.set(Math.sin(ballAngle)*radius,.25+(moving?.06*Math.abs(Math.sin(time/60))*(1-t):0),Math.cos(ballAngle)*radius);
        renderer.render(scene,camera);frame=requestAnimationFrame(draw);
      }
      frame=requestAnimationFrame(draw);
      cleanup=()=>{cancelAnimationFrame(frame);observer.disconnect();scene.traverse(obj=>{if(obj instanceof THREE.Mesh){obj.geometry.dispose();const mats=Array.isArray(obj.material)?obj.material:[obj.material];mats.forEach(m=>m.dispose());}});texture.dispose();renderer.dispose();renderer.domElement.remove();};
    }).catch(() => { if(!disposed) setFailed(true); });
    return ()=>{disposed=true;cleanup();};
  }, []);
  return <div className="w-full text-center">
    <div ref={host} className="roulette-scene" role="img" aria-label="European single-zero Roulette wheel">
      {failed && <div className="flex h-full items-center justify-center font-display text-primary">European Roulette · 0–36</div>}
    </div>
    <div className="min-h-16" aria-live="polite">{winningNumber!==null&&!spinning?<><p className="font-display text-xl text-primary">{winningNumber} · {getNumberColor(winningNumber).toUpperCase()}</p><p className="mt-1 text-xs text-muted-foreground">Round #{roundNumber}</p></>:<p className="text-xs uppercase text-muted-foreground">{spinning?"Ball in motion":"European single zero · 37 pockets"}</p>}</div>
  </div>;
}

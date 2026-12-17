import type { RoverPaintContext, RoverPart } from './rover.js';
import { TILE_W, TILE_H, TILE_Z } from './sprites.js';

type Point = [number, number, number];
export interface ExplorationRoverOptions {
  /** Tile projection ratios, so equipment stays aligned with the host camera. */
  groundRatio?: number;
  heightRatio?: number;
  scale?: number;
  /** Cosmetic body finish, evaluated at draw time so hosts can change it live. */
  bodyColors?: () => readonly string[];
  when?: (context: RoverPaintContext) => boolean;
}

/** An uncrewed six-wheel rover, shared by surface-scene hosts. No simulation state is changed. */
export function explorationRoverPart(options: ExplorationRoverOptions = {}): RoverPart {
  return {
    id: 'exploration-rover', order: 50, when: options.when,
    draw(ctx, p) {
      // drawRover mirrors its legacy sprites; this model projects every heading itself.
      const scale = options.scale ?? 1.35;
      ctx.scale(p.flip * scale, scale);
      const angle = p.facing * Math.PI / 2, c = Math.cos(angle), s = Math.sin(angle);
      const world = ([x, y, z]: Point): Point => [x*c-y*s, x*s+y*c, z];
      const project = ([x,y,z]: Point): [number,number] => [(x-y)*Math.SQRT1_2, (x+y)*Math.SQRT1_2*(options.groundRatio ?? TILE_H/TILE_W)-z*(options.heightRatio ?? TILE_Z/(TILE_W/2))];
      const faces: { points: Point[]; color: string; depth: number }[] = [];
      const face = (points: Point[], color: string) => {
        const transformed = points.map(world);
        faces.push({points: transformed, color, depth: transformed.reduce((v,q) => v+q[0]+q[1]+q[2]*.03,0)/points.length});
      };
      const box = (x: number,y: number,z: number,w: number,d: number,h: number,top: string,side = '#a8b7b2') => {
        const a: Point = [x,y,z], b: Point = [x+w,y,z], cc: Point = [x+w,y+d,z], dd: Point = [x,y+d,z];
        const up = ([u,v,t]: Point): Point => [u,v,t+h];
        face([a,b,up(b),up(a)],side); face([b,cc,up(cc),up(b)],side);
        face([cc,dd,up(dd),up(cc)],side); face([dd,a,up(a),up(dd)],side);
        face([up(a),up(b),up(cc),up(dd)],top);
      };
      // A bar with actual width and depth, rather than a screen-space stroke.
      const bar = (a: Point,b: Point,width: number,color: string) => {
        const axis = Math.abs(b[2]-a[2]) > Math.abs(b[0]-a[0]) ? [width,0,0] : [0,0,width];
        const ring = ([x,y,z]: Point): Point[] => [[x-axis[0],y-width,z-axis[2]],[x+axis[0],y-width,z+axis[2]],[x+axis[0],y+width,z+axis[2]],[x-axis[0],y+width,z-axis[2]]];
        const aa = ring(a), bb = ring(b);
        for(let i=0;i<4;i++) face([aa[i],aa[(i+1)%4],bb[(i+1)%4],bb[i]],color);
        face(bb,color);
      };
      const colours = options.bodyColors?.() ?? [];
      const finish = colours.length > 1 ? ctx.createLinearGradient(-12, 0, 12, 0) : null;
      colours.forEach((colour, index) => finish?.addColorStop(index / (colours.length - 1), colour));
      const poly = (points: Point[],color: string,outline = true) => {
        ctx.beginPath(); points.map(project).forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.closePath();
        ctx.fillStyle=color === p.body && finish ? finish : color; ctx.fill();
        if(outline){ctx.strokeStyle='#34444a';ctx.lineWidth=.4;ctx.stroke();}
      };
      poly(Array.from({length:24},(_,i): Point => {const t=i*Math.PI/12;return world([Math.cos(t)*14,Math.sin(t)*9,0]);}), 'rgba(21,30,34,.18)',false);
      // Three broad, separate wheels per side, with open rocker/bogie suspension.
      for(const side of [-1,1]) {
        for(const x of [-9,0,9]) {
          const cy=side*7, r=3.6, inner=cy-side*.85, outer=cy+side*.85;
          const ring = (y: number,radius: number): Point[] => Array.from({length:12},(_,i): Point => {const t=i*Math.PI/6;return [x+Math.cos(t)*radius,y,3.6+Math.sin(t)*radius];});
          const aa=ring(inner,r),bb=ring(outer,r);
          for(let i=0;i<12;i++) face([aa[i],aa[(i+1)%12],bb[(i+1)%12],bb[i]], i%2 ? '#29363a':'#435054');
          face(aa,'#29363a');face(bb,'#29363a');
          face(ring(outer+side*.05,1.55),'#b6bcb0');face(ring(inner-side*.05,1.55),'#b6bcb0');
          bar([x,side*6,3.6],[x===9?3:-3,side*5,6.3],.4,'#c9b994');
        }
        bar([-9,side*5.8,3.6],[-3,side*5,6.3],.45,'#d5b98a');
        bar([-3,side*5,6.3],[0,side*5.8,3.6],.45,'#d5b98a');
        bar([-3,side*5,6.3],[3,side*5,6.3],.45,'#d5b98a');
      }
      // Low instrument deck with daylight visible underneath; no passenger cabin or windscreen.
      box(-8,-3.8,5.7,16,7.6,1.5,p.body,'#a9b7b0');
      box(-5,-2.3,4.5,8,4.6,1.2,'#536267','#536267');
      box(4,-3.9,6.1,3,7.8,1.2,'#df9555','#b66a3d');
      if(p.has.solar) {
        for(const side of [-1,1]) {
          box(-8,side<0?-6:.8,7.3,9,5.2,.25,'#284e65','#425d67');
          for(const x of [-6,-4,-2]) box(x,side<0?-5.8:1,7.58,.13,4.8,.02,'#8daeb7');
        }
      }
      if(p.has.rtg) box(-7,-1.5,7.4,3,3,2,'#8b8e81','#626b65');
      if(p.load>0) box(-5,-2,7.4,3,4,1.4,'#bda47d','#927752');
      if(p.has.camera || p.has.scanner) {
        bar([4,0,7.4],[4,0,17],.48,'#cec9af');
        box(2.5,-2,16,3,4,2.4,'#e1dfc9','#a8b7b2');
        // Twin forward navigation cameras on a narrow mast head.
        for(const y of [-1.45,.65]) box(5.55,y,16.5,.45,.85,.85,'#1f3944','#1f3944');
      }
      if(p.has.tool) {
        const dip=p.mining ? (1+Math.sin(p.time*16))*.7:0;
        bar([7,2,7.3],[11,2,9],.65,'#d5b98a');
        bar([11,2,9],[15,2,4-dip],.55,'#d5b98a');
        box(13.8,.9,2.4-dip,2.4,2.2,2.1,'#778b8d','#4b6067');
        bar([15,2,2.6-dip],[16.5,2,1.2-dip],.45,'#b5bdb7');
      }
      faces.sort((a,b)=>a.depth-b.depth).forEach(f=>poly(f.points,f.color));
    },
  };
}

import fs from 'fs';import {MeshoptSimplifier as M} from 'meshoptimizer';await M.ready;
const f=n=>{const b=fs.readFileSync(n);return b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};
const P=new Float32Array(f('pos.bin')),I=new Uint32Array(f('idx.bin'));
const [o,e]=M.simplify(I,P,3,+process.argv[2]*3,0.01);console.log(o.length/3,'err',e);fs.writeFileSync('idx2.bin',Buffer.from(o.buffer,o.byteOffset,o.byteLength));

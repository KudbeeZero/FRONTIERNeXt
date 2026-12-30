/** Packs a dev-only page into plain files that open by double-click. node script/labPage.cjs <out dir> [architecture|replay] */
const fs=require("fs"),path=require("path");
const page=process.argv[3]||"architecture",app=path.resolve(__dirname,".."),src=path.join(app,`client/src/${page}-lab`),out=path.resolve(process.argv[2]);
const pn=path.join(app,"../../node_modules/.pnpm"),esbuild=require(path.join(pn,"esbuild@0.27.3/node_modules/esbuild"));
fs.mkdirSync(page==="architecture"?path.join(out,"art"):out,{recursive:true});
const r=esbuild.buildSync({entryPoints:[path.join(src,"page.ts")],bundle:true,format:"iife",target:"es2022",minify:true,outfile:path.join(out,page+".js"),alias:{"@shared":path.join(app,"shared")},nodePaths:[path.join(app,"node_modules")],define:{"process.env.NODE_ENV":'"production"',"import.meta.env":"{}"},logLevel:"error"});
fs.writeFileSync(path.join(out,"index.html"),fs.readFileSync(path.join(app,`client/${page}.html`),"utf8").replace(/<script type="module".*<\/script>/,`<script src="planet.js"></script><script src="${page}.js"></script>`));
fs.writeFileSync(path.join(out,"planet.js"),`window.PLANET="data:image/webp;base64,${fs.readFileSync(path.join(app,"client/public/textures/planets/ascendancy/planet_albedo_light.webp")).toString("base64")}"`);
if(page==="architecture")for(const t of["sentinel","phantom","reaper"])fs.copyFileSync(path.join(app,`client/public/nft/commanders/${t}.png`),path.join(out,"art",t+".png"));
console.log(fs.readdirSync(out).map(f=>f+" "+fs.statSync(path.join(out,f)).size).join("\n"));

// Keep ASCII for Windows PowerShell pipelines. Run with Node 24+.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const repo = "harlan1012/gemini-ego-mcp";
function gh(...args) {
  return execFileSync("gh",args,{encoding:"utf8",windowsHide:true,maxBuffer:4*1024*1024});
}
function main(){
  if(Number(process.versions.node.split(".")[0])<24)throw Error("Install Node.js 24+ first");
  const releases=JSON.parse(gh("api","repos/"+repo+"/releases"));
  const release=releases.find(r=>!r.draft && /^v\d+\.\d+\.\d+$/.test(r.tag_name) &&
    r.assets.some(a=>a.name==="gemini-ego-mcp-"+r.tag_name+".tar.gz"));
  if(!release)throw Error("No compatible release available");
  const tag=release.tag_name;
  const asset=release.assets.find(a=>a.name==="gemini-ego-mcp-"+tag+".tar.gz");
  if(!/^sha256:[a-f0-9]{64}$/.test(asset.digest))throw Error("Missing GitHub SHA256 digest");
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gemini-ego-"));
  try{
    console.log("Gemini Ego MCP",tag,process.platform,process.arch);
    const archive=path.join(tmp,asset.name);
    gh("release","download",tag,"--repo",repo,"--pattern",asset.name,"--dir",tmp);
    const hash=createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
    if("sha256:"+hash!==asset.digest)throw Error("Release checksum mismatch");
    execFileSync("tar",["-xzf",archive,"-C",tmp],{windowsHide:true});
    if("v"+JSON.parse(fs.readFileSync(path.join(tmp,"package.json"))).version!==tag)
      throw Error("Release version mismatch");
    const args=process.argv.slice(2);
    execFileSync(process.execPath,[path.join(tmp,"manage.mjs"),...(args.length?args:["sync"])],
      {stdio:"inherit",windowsHide:true});
  }finally{
    fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
  }
}
try{main();}catch(e){console.error(e.message);process.exitCode=1;}

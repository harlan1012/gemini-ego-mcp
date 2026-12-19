import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";

const source = path.dirname(fileURLToPath(import.meta.url));
const win=process.platform==="win32";
const home=os.homedir();
const appData=win ? process.env.LOCALAPPDATA : path.join(home,process.platform==="darwin"?"Library/Application Support":".local/share");
const root = path.resolve(process.env.GEMINI_EGO_PARENT || appData, "GeminiEgoMCP");
const launcher = path.join(root, "start.cjs");
const statePath = path.join(root,"state.json");
const read = f => JSON.parse(fs.readFileSync(f,"utf8"));
const state = fs.existsSync(statePath) ? read(statePath) : {targets:[]};
const version = read(path.join(source,"package.json")).version;
const [request="doctor", ...args] = process.argv.slice(2);
const action=request==="sync" && state.active ? "update" : request==="sync" ? "install" : request;
const get = (k,d) => args.find(x=>x.startsWith("--"+k+"="))?.slice(k.length+3) ?? d;
const name = get("name","gemini-web");
const valid = s => /^[a-zA-Z0-9_-]+$/.test(s);
const folder = id => {
  if(!/^\d+\.\d+\.\d+-[a-f0-9]{8}$/.test(id)) throw Error("Invalid release id");
  return path.join(root,id);
};
function save() {
  if(fs.existsSync(statePath))fs.copyFileSync(statePath,path.join(root,"state.backup.json"));
  const tmp = statePath+"."+randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(state,null,2));
  fs.renameSync(tmp,statePath);
}
function run(file,...argv) {
  const r=spawnSync(file,argv,{encoding:"utf8",windowsHide:true,timeout:30000});
  if(r.status!==0) throw Error(file+" "+(r.error?.message||r.stderr||"exited "+r.status));
  return r.stdout;
}
function locate(...candidates) {
  for(const p of candidates.filter(Boolean)){
    if(path.isAbsolute(p)){if(fs.existsSync(p)) return p;continue;}
    for(const d of process.env.PATH.split(path.delimiter)){
      if(path.isAbsolute(d)&&fs.existsSync(path.join(d,p)))return path.join(d,p);
    }
  }
}
const unixCli = name=>locate(name,...[".local/bin",".agy/bin",".antigravity/antigravity/bin"].map(d=>path.join(home,d,name)), "/opt/homebrew/bin/"+name,"/usr/local/bin/"+name);
const ego = !win ? locate(process.env.GEMINI_EGO_EXE,unixCli("ego-browser"),path.join(home,".local/share/ego/active_version_dir/ego-browser")) : locate(process.env.GEMINI_EGO_EXE,path.join(os.homedir(),".local/share/ego/active_version_dir/ego-browser.exe"),"ego-browser.exe");
const orca = !win ? locate(process.env.ORCA_CLI_COMMAND,unixCli("orca"),"/Applications/Orca.app/Contents/Resources/bin/orca") : locate(process.env.ORCA_CLI_COMMAND,"orca.exe",path.join(process.env.LOCALAPPDATA,"Programs/orca/resources/bin/orca.exe"));
const agy = !win ? unixCli("agy") : locate("agy.exe",path.join(process.env.LOCALAPPDATA,"agy/bin/agy.exe"));
const normalize = s=>s.replaceAll("\\","/").replaceAll('"',"").trim();
function lookup(t){
  if(t.bot){
    const info = JSON.parse(run(orca,"bot","tools","--bot",t.bot,"--json")).result;
    const x=info.own.find(x=>x.name===t.name);
    if(x)return normalize(x.detail)===normalize(t.command)?"owned":"conflict";
    return info.inherited?.some(x=>x.name===t.name)?"conflict":"absent";
  }
  const line=run(agy,"mcp","list").split(/\r?\n/).find(l=>l.trim().split(/\s+/)[0]===t.name);
  if(!line)return "absent";
  return normalize(line).endsWith(" "+normalize(t.command))?"owned":"conflict";
}
function register(bot){
  const command=bot?(win?'node':'"'+process.execPath+'"')+' "'+launcher.replaceAll("\\","/")+'"':process.execPath+" "+launcher;
  const t={bot,name,command};
  const existing=lookup(t);
  if(existing==="conflict")throw Error("Existing entry kept. Choose --name=another-name");
  const known=state.targets.some(x=>x.bot===bot&&x.name===name);
  if(existing==="owned"&&!known)throw Error("Existing unmanaged registration kept");
  if(existing==="absent"){
    if(bot)run(orca,"bot","tools","add",command,"--name",name,"--bot",bot);
    else run(agy,"mcp","add",name,process.execPath,launcher);
    if(!known)state.targets.push(t);
    save();
  }
  if(lookup(t)!=="owned")throw Error("Verify registration manually");
  console.log("Registered",bot||"Antigravity",name);
}
async function probe(entry,live){
  const client=new Client({name:"gemini-ego-doctor",version});
  const transport=new StdioClientTransport({command:process.execPath,args:[entry],
    env:{...process.env,GEMINI_DRIVER:"ego"},stderr:"inherit"});
  try{
    await client.connect(transport);
    const tools=(await client.listTools()).tools;
    console.log(client.getServerVersion(), "tools",tools.length);
    if(tools.length!==7)throw Error("Tool list incomplete");
    if(live){
      const r=await client.callTool({name:"gemini_status",arguments:{recent_limit:0}},undefined,{timeout:90000});
      const s=JSON.parse(r.content[0].text);
      console.log({browser:s.browser,logged_in:s.logged_in,model:s.model_label});
      if(!s.logged_in||s.browser!=="Ego"||!s.window_or_page_ready)throw Error("Open Gemini in Ego and sign in, then run status again.");
    }
  }finally{await client.close();}
}
// npx may hoist dependencies outside the package. Build a self-contained
// runtime in the new version directory before switching the stable launcher.
function installRuntime(dest) {
  const bin=path.dirname(process.execPath);
  const npm=[process.env.npm_execpath && path.join(path.dirname(process.env.npm_execpath),"npm-cli.js"),
    path.join(bin,"node_modules/npm/bin/npm-cli.js"),path.resolve(bin,"../lib/node_modules/npm/bin/npm-cli.js")].find(p=>p&&fs.existsSync(p));
  if(!npm)throw Error("npm CLI not found. Run setup via npx.");
  const pkg=read(path.join(dest,"package.json"));
  const runtime={name:pkg.name,version:pkg.version,private:true,type:"module",dependencies:pkg.dependencies};
  fs.writeFileSync(path.join(dest,"package.json"),JSON.stringify(runtime));
  const result=spawnSync(process.execPath,[npm,"install","--ignore-scripts","--omit=dev","--prefer-offline","--no-audit","--no-fund"],
    {cwd:dest,windowsHide:true,stdio:"inherit",timeout:180000});
  if(result.status!==0)throw Error("Failed to install runtime dependencies");
}
async function main(){
  console.log({node:process.version,ego,orca,agy,active:state.active,root});
  if(Number(process.versions.node.split(".")[0])<24)throw Error("Requires Node 24+");
  if(!valid(name))throw Error("Invalid name");
  if(action==="uninstall"){
    for(const t of [...state.targets]){
      const status=lookup(t);
      if(status==="conflict") throw Error("Registration changed, preserved: "+t.name);
      if(status==="owned"){
        if(t.bot)run(orca,"bot","tools","rm",t.name,"--bot",t.bot);
        else run(agy,"mcp","remove",t.name);
        if(lookup(t)!=="absent")throw Error("Removal failed");
      }
      state.targets.splice(state.targets.indexOf(t),1);save();
    }
    if(state.active){
      for(const id of state.releases)fs.rmSync(folder(id),{recursive:true,force:true});
      fs.rmSync(launcher,{force:true});fs.unlinkSync(statePath);fs.rmSync(path.join(root,"state.backup.json"),{force:true});
      if(!fs.readdirSync(root).length)fs.rmdirSync(root);
    }
    console.log("Uninstalled. User history retained.");return;
  }
  if(!ego)throw Error("Install Ego Lite or set GEMINI_EGO_EXE");
  if(action==="doctor"||action==="status"){
    for(const t of state.targets)console.log(t.bot||"agy",t.name,lookup(t));
    return probe(state.active?launcher:path.join(source,"dist/src/index.js"),action==="status");
  }
  if(action==="rollback"){
    if(!state.previous)throw Error("No previous version");
    await probe(path.join(folder(state.previous),"dist/src/index.js"),false);
    [state.active,state.previous]=[state.previous,state.active];save();
    console.log("Restored",state.active);return;
  }
  if(!["install","update"].includes(action))throw Error("Use install, update, rollback, status, doctor or uninstall");
  if(action==="update"&&!state.active)throw Error("Install first");
  const npmSetup=process.env.GEMINI_EGO_NPM_SETUP==="1";
  if(!npmSetup&&fs.existsSync(path.join(source,"node_modules/.modules.yaml")))throw Error("Install from the release archive");
  if(!state.active&&fs.existsSync(root)&&fs.readdirSync(root).length)throw Error("Nonempty unmanaged folder");
  if(request==="sync"&&state.active){
    const current=state.active.split("-")[0].split(".").map(Number);
    const delta=version.split(".").map((n,i)=>Number(n)-current[i]).find(n=>n!==0);
    if(delta<0)throw Error("Refusing automatic downgrade");
    if(!delta){console.log("Already current",version);return probe(launcher,false);}
  }
  if(!state.active||!state.active.startsWith(version+"-")){
    const id=version+"-"+randomUUID().slice(0,8);
    const dest=folder(id);
    fs.mkdirSync(dest,{recursive:true});
    try{
      for(const f of ["package.json","dist","config","web","NOTICE","LICENSE","README.md","manage.mjs","gemini-ego.cmd"])
        fs.cpSync(path.join(source,f),path.join(dest,f),{recursive:true});
      if(npmSetup)installRuntime(dest);
      else fs.cpSync(path.join(source,"node_modules"),path.join(dest,"node_modules"),{recursive:true});
      await probe(path.join(dest,"dist/src/index.js"),false);
      if(!state.active)fs.writeFileSync(launcher,
        'const id=require("./state.json").active;\nif(!/^\\d+\\.\\d+\\.\\d+-[a-f0-9]{8}$/.test(id))throw Error("Invalid release");\nimport("./"+id+"/dist/src/index.js");\n',{flag:"wx"});
      state.previous=state.active;state.active=id;
      state.releases=[...(state.releases||[]),id];save();
    }catch(e){fs.rmSync(dest,{recursive:true,force:true});throw e;}
  }
  if(action==="install"){
    let bots=get("bots","codex,gemini").split(",").filter(Boolean);
    const hosts=get("hosts","auto");
    const wanted=hosts==="auto"?[...(agy?["agy"]:[]),...(orca?["orca"]:[])]:hosts.split(",");
    if(wanted.some(h=>!["agy","orca","none"].includes(h)))throw Error("Invalid --hosts");
    if(wanted.includes("orca")&&orca&&!get("bots","")){
      const available=JSON.parse(run(orca,"bot","list","--json")).result.bots.map(b=>b.name);
      bots=bots.filter(b=>available.includes(b));
      if(!bots.length)console.warn("No codex/gemini bot. Specify install --bots=yourbot");
    }
    const targets=[...(wanted.includes("agy")?[""]:[]),...(wanted.includes("orca")?bots:[])];
    for(const bot of targets){
      try{if(bot&&!valid(bot))throw Error("Invalid bot");register(bot);}
      catch(e){console.warn(bot||"agy",e.message);process.exitCode=1;}
    }
    if(!targets.length)console.log("Manual MCP entry: node",launcher);
  }
  console.log("Active",state.active,"Reload MCP connections. Run status to verify login.");
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

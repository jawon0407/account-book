const fs=require("node:fs");
const crypto=require("node:crypto");
const path=require("node:path");
const {execFile}=require("node:child_process");
const modelSha="2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139";
const hash=async file=>{
  const h=crypto.createHash("sha256");
  for await (const buffer of fs.createReadStream(file))h.update(buffer);
  return h.digest("hex");
};
function invoke(python,model,cache,prompt) {
  return new Promise((resolve,reject)=>{
    const child=execFile(python,[path.join(__dirname,"local-model-worker.py"),model,cache],
      {timeout:90000,maxBuffer:4*1024*1024,windowsHide:true},(error,stdout,stderr)=>{
        if(error) {
          reject(new Error("Offline model process failed: "+(stderr||error.message).slice(-1600))); return;
        }
        try{
          const rows=stdout.split(/\r?\n/).filter(l=>l.startsWith("PROBE_RESULT "));
          if(rows.length!==1)throw new Error("Offline worker did not produce one response");
          resolve(JSON.parse(rows[0].slice("PROBE_RESULT ".length)));
        } catch(e) {reject(e);}
      });
    child.stdin.on("error",reject);
    child.stdin.end(JSON.stringify({prompt}),"utf8");
  });
}
module.exports = { invoke, hash, modelSha };

#!/usr/bin/env node
const a=process.argv.slice(2);
if(a.includes("--version")){console.log("2026.12.30");return;}
if(a.includes("-version")){console.log("ffmpeg version mock");return;}
if(a.includes("--help")){console.log("--js-runtimes");return;}
if(a.includes("--list-extractors")){console.log("youtube\nyoutube:tab\nVimeo");return;}
if(a.includes("--extractor-descriptions")){console.log("youtube: YouTube videos\nyoutube:tab: YouTube playlists\nVimeo: Vimeo videos");return;}
const url=a.at(-1)||"";
if(a.includes("--dump-single-json")){
  if(a.includes("--flat-playlist"))console.log(JSON.stringify({entries:url.includes("youtube.com")?[{url:"https://www.youtube.com/watch?v=abcdefghijk",title:"First item"},{url:"https://www.youtube.com/watch?v=lmnopqrstuv",title:"Second item"}]:[{url:"https://example.test/fast-one",title:"First item"},{url:"https://example.test/fast-two",title:"Second item"}]}));
  else console.log(JSON.stringify({title:"Sample video",uploader:"Test creator",duration:30,extractor_key:"Mock",formats:[{format_id:"18",ext:"mp4",width:640,height:360,vcodec:"avc1",acodec:"mp4a",filesize_approx:2048,url:"https://secret.test",http_headers:{Authorization:"not returned"}}]}));
  return;
}
if(url.includes("fallback")&&a.includes("bv*+ba/b")){console.error("ERROR: Requested format is not available");process.exit(1);}
if(url.includes("drm")){console.error("ERROR: This video is DRM protected");process.exit(1);}
if(url.includes("slow")){console.log("[download] 10% at 2MiB/s ETA 00:04");setTimeout(()=>{console.log("[download] 100%");},5000);return;}
console.log("[mock format] "+(a.includes("-f")?a[a.indexOf("-f")+1]:"")+" "+(a.includes("--merge-output-format")?"explicit-merge":"no-merge"));
const out=a.indexOf("-P");if(out>=0){const fs=require("node:fs"),path=require("node:path");fs.mkdirSync(a[out+1],{recursive:true});const file=path.join(a[out+1],"Mock file.mp4");fs.writeFileSync(file,"mock-original-video-bytes");console.log("YTDFORGE_FINAL:"+JSON.stringify(file));}
console.log("[download] 100%");console.log("[Merger] Mock output"); 

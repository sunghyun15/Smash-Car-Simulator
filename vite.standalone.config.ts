import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {defineConfig,type Plugin} from 'vite';

/** Inline every runtime dependency so the game also works from a file:// URL. */
function singleHtml():Plugin {
  return {
    name:'standalone-html',
    enforce:'post',
    transformIndexHtml(html){
      return html.replace(/<link\b[^>]*https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>\s*/g,'')
        .replace('</head>','<meta name="car-simulator-build" content="standalone" /></head>');
    },
    generateBundle(_,bundle){
      const htmlAsset=bundle['index.html'];
      if(!htmlAsset||htmlAsset.type!=='asset')this.error('The standalone HTML entry was not generated.');
      let html=String(htmlAsset.source);
      const chunks=Object.values(bundle).filter(file=>file.type==='chunk');
      if(chunks.length!==1)this.error('The standalone build must contain one JavaScript bundle.');
      for(const file of Object.values(bundle)){
        if(file.type==='chunk'){
          if(file.imports.length||file.dynamicImports.length)this.error('A standalone bundle still imports another file.');
          const code=file.code.replace(/<\/script/gi,'<\\/script');
          html=html.replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/,()=>`<script type="module">${code}</script>`);
          delete bundle[file.fileName];
        }else if(file.fileName.endsWith('.css')){
          html=html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/,()=>`<style>${String(file.source)}</style>`);
          delete bundle[file.fileName];
        }else if(file!==htmlAsset){
          this.error(`A standalone resource was not inlined: ${file.fileName}`);
        }
      }
      if(/<(?:script|link)\b[^>]*(?:src|href)=["'](?:\.\/)?assets\//i.test(html))this.error('The HTML still references an external build resource.');
      htmlAsset.source=html;
    },
  };
}

export default defineConfig({
  base:'./',
  plugins:[react(),tailwindcss(),singleHtml()],
  build:{
    outDir:'standalone',
    emptyOutDir:true,
    assetsInlineLimit:()=>true,
    cssCodeSplit:false,
    modulePreload:false,
    rolldownOptions:{output:{codeSplitting:false}},
  },
});

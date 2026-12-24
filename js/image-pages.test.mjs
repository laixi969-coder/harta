import { describe, expect, it } from 'vitest';
import { makeImagePages, parseImagePages, validateImagePageSet, imagePageSetWarning, wrapCanvasText, wrapCoverText, normalizeImageDraft, imageDraftIssues, makeCover, paginateProse } from './image-pages.js';
import { productionIssues } from './production-workflow.js';
import { renderProduction } from './growth-ui.js';

it('keeps a decimal measurement and closing punctuation together on product cards',()=>{
  const ctx={measureText:text=>({width:Array.from(text).length})};
  const lines=wrapCanvasText(ctx,'标注值1.0 升款，另看高度。',8);
  expect(lines.join('')).toBe('标注值1.0 升款，另看高度。');
  expect(lines.some(s=>s.includes('1.0 升款，'))).toBe(true);expect(lines.some(s=>/^[，。]/.test(s))).toBe(false);
});

describe('图文成品',()=>{
  const shots='1. 画面：卷尺量柜内，文字：先测柜内净高\n2. 画面：叠放收纳盒，文字：叠放还要另留取放空间。';
  const cover='低柜放不下\n先查12厘米';
  const fields={title:'买收纳盒前先量净高',cover,coverLayout:'两行',script:'窄款连盖高度为十二厘米。',shots};
  it('平台原稿存有制作说明时，制作台分离读者文字并保留旧稿、实拍及制作备注',()=>{
    const pagePhotos=JSON.stringify([{id:'1',name:'尺子.png',point:'center',label:'刻度线'}]);
    const result=normalizeImageDraft({shots,pagePhotos,imagePlan:'保留手工备注'});
    expect(result.shots).toBe('先测柜内净高\n叠放还要另留取放空间。');
    expect(result.imagePlan).toContain('保留手工备注');
    expect(result.imagePlan).toContain(shots);
    expect(result.pagePhotos).toBe(pagePhotos);
    expect(normalizeImageDraft(result)).toEqual(result);
    const pack={id:'image-legacy',origin:{format:'image'},shells:{小红书:[{...fields,body:fields.script}]}};
    const ui=renderProduction('shop',pack,'小红书',0);
    expect(ui).toContain('rows="3">'+result.shots+'</textarea>');
    expect(ui).toContain('rows="3">'+shots+'</textarea>');
    expect(pack.shells.小红书[0].shots).toBe(shots);
  });
  it('保留旧稿中以空行标出的页面分组',()=>{
    const raw=Array.from({length:7},(_,i)=>'第'+(i+1)+'页：\n判断'+i+'\n细节'+i).join('\n\n');
    const pack={id:'grouped',origin:{format:'image'},shells:{小红书:[{shots:raw}]}};
    const ui=renderProduction('shop',pack,'小红书',0);
    expect(ui).toContain('判断0 · 细节0\n判断1 · 细节1');
    expect(ui).toContain('按空行整理');
  });
  it('混合页保留可用文字、原稿和实拍页序，补写指定页后才可制图',()=>{
    const photos=['柜门','尺子','收纳盒'].map(id=>({id,name:id+'.png',point:'center',label:''}));
    const pagePhotos=JSON.stringify(photos);
    for(const raw of [
      '先开柜门\n画面：尺子特写\n最后试放收纳盒。',
      '1. 画面：柜门，文字：先开柜门\n2. 画面：尺子特写\n3. 画面：收纳盒，文字：最后试放收纳盒。',
      '第1页\n画面：柜门\n文字：先开柜门\n\n第2页\n画面：尺子特写\n\n第3页\n文字：最后试放收纳盒。',
      [{visual:'柜门',text:'先开柜门'},{visual:'尺子特写'},{visual:'收纳盒',text:'最后试放收纳盒。'}],
    ]){
      const draft=normalizeImageDraft({shots:raw,imagePlan:'原有说明',pagePhotos});
      const [first,missing,last]=draft.shots.split('\n');
      expect([first,last]).toEqual(['先开柜门','最后试放收纳盒。']);
      expect(draft).toMatchObject({pagePhotos,unresolvedPages:[2]});
      expect(draft.imagePlan).toContain('原有说明');
      expect(draft.imagePlan).toContain(typeof raw==='string'?raw:JSON.stringify(raw,null,2));
      expect(normalizeImageDraft(draft)).toEqual(draft);
      expect(draft.warnings.join('')).toContain('第2页');
      expect(imageDraftIssues(draft).join('')).toContain('第2页');
      expect(()=>validateImagePageSet(draft.shots,['page-01.png','page-02.png','page-03.png'])).toThrow('第2页');
      expect(paginateProse(draft.shots)).toBeNull();
      const painted=[];
      const canvas=()=>{
        const row=[];
        painted.push(row);
        return {getContext:()=>({fillRect(){},drawImage:img=>row.push(img.id),fillText:text=>row.push(text),measureText:()=>({width:100})}),toDataURL:()=>''};
      };
      const images=JSON.parse(draft.pagePhotos).map(photo=>({...photo,image:{id:photo.id,naturalWidth:100,naturalHeight:100}}));
      expect(()=>makeImagePages(draft.shots,'paper',canvas,images)).toThrow('第2页');
      expect(painted).toHaveLength(0);
      const fixed=draft.shots.replace(missing,'用尺子量净高');
      expect(imageDraftIssues({...draft,shots:fixed})).toEqual([]);
      makeImagePages(fixed,'paper',canvas,images);
      expect(painted.map(row=>row.slice(-2))).toEqual([['柜门',first],['尺子','用尺子量净高'],['收纳盒',last]]);
    }
  });
  it('首尾两页待补时保留中间页并指明两个页码',()=>{
    const raw='画面：示意图\n核对门宽\n备注：补拍';
    const result=normalizeImageDraft({shots:raw});
    expect(result.unresolvedPages).toEqual([1,3]);
    expect(result.shots.split('\n')[1]).toBe('核对门宽');
    expect(()=>parseImagePages(result.shots)).toThrow('第1、3页');
    const html=renderProduction('shop',{id:'partial',origin:{format:'image'},shells:{小红书:[{shots:raw}]}},'小红书',0);
    expect(html).toContain('第1、3页');
    expect(html).toContain(result.shots+'</textarea>');
  });
  it('不能确定对外文字时保留原始说明，检查和制图都拒绝把它印到页面上',()=>{
    for(const raw of ['画面：卷尺','第1页：文字：甲；画面：乙','0-3秒｜特写｜柜门轻合','2. 画面：厨房，文字：先测量']){
      expect(normalizeImageDraft({shots:raw})).toMatchObject({shots:'',imagePlan:raw});
      expect(()=>makeImagePages(raw)).toThrow('制作说明');
      expect(productionIssues({...fields,shots:raw},false,'小红书',null,'image').join('')).toContain('制作说明');
    }
    for(const raw of [Array(11).fill('项目').join('\n'),'长'.repeat(91)]){
      expect(productionIssues({...fields,shots:raw},false,'小红书',null,'image').join('')).toMatch(/10页|90字/);
    }
    const mark={id:'1',name:'卷尺.png',label:'备注：待拍',point:'left'};
    expect(imageDraftIssues({shots:'先量柜内净高',pagePhotos:JSON.stringify([mark])})).toContainEqual(expect.stringContaining('实拍标注'));
    expect(imageDraftIssues({shots:'先量柜内净高',pagePhotos:JSON.stringify([null,{...mark,label:''}])})).toContainEqual(expect.stringContaining('图片页数'));
  });
  it('文字封面尊重断行和词组，整组预检发现排版超限',()=>{
    const printed=[],ctx={fillRect(){},fillText:text=>printed.push(text),measureText:s=>({width:Array.from(s).length*100})};
    const canvas=()=>({getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,AA=='});
    makeCover(cover,'ink',null,canvas);
    expect(printed).toEqual(['低柜放不下','先查12厘米']);
    expect(wrapCoverText(ctx,'低柜放不下，先查12厘米',760)).toEqual(['低柜放不下，','先查12厘米']);
    expect(imageDraftIssues({cover:'一\n二\n三\n四\n五'}).join('')).toContain('4 行');
    expect(()=>makeCover('画面：量净高','ink',null,canvas)).toThrow('封面制作说明');
  });
  it('工作室送回短视频时对照发布描述，口播留在脚本内',()=>{
    const pack={id:'video-return',origin:{format:'video'},shells:{抖音:[{title:'标题',caption:'原描述',body:'当前口播'}]},studioReturnDrafts:{'抖音|0':{id:'r',title:'标题',body:'新描述'}}};
    const review=renderProduction('shop',pack,'抖音',0).split('data-studio-return-review>')[1].split('</section>')[0];
    expect(review).toContain('原描述');expect(review).toContain('新描述');expect(review).not.toContain('当前口播');
  });
});
describe('图文逐页模板',()=>{
  it('accepts 1–10 pages and refuses to truncate long content',()=>{
    expect(parseImagePages('一页')).toEqual(['一页']);
    expect(()=>parseImagePages('')).toThrow('1至10');
    expect(()=>parseImagePages(Array(11).fill('一页').join('\n'))).toThrow('1至10');
    expect(()=>parseImagePages(`${'字'.repeat(91)}\n二\n三`)).toThrow('90字');
    expect(parseImagePages('第一段\n\n第二段\n第三段')).toEqual(['第一段','第二段','第三段']);
  });
  it('逐页文案与已保存图片数量一致且编号连续，旧素材缺页不能沿用',()=>{
    expect(validateImagePageSet('第一行\n\n第二行',['page-02.png','page-01.png'])).toEqual(['page-01.png','page-02.png']);
    expect(()=>validateImagePageSet('第一行\n第二行',['page-01.png'])).toThrow('图文页不完整');
    expect(imagePageSetWarning('第一行\n第二行',['page-01.png'])).toContain('缺页');
    expect(imagePageSetWarning('',[])).toBe('');
    expect(()=>validateImagePageSet('第一行\n第二行',['page-01.png','page-01.png'])).toThrow('图文页不完整');
    expect(()=>validateImagePageSet('第一行\n第二行',['page-01.png','page-03.png'])).toThrow('图文页不完整');
  });
  it('wraps by measured width without losing characters',()=>{
    const ctx={measureText:s=>({width:Array.from(s).length*10})};
    const text='厨房🙂ABC选择';expect(wrapCanvasText(ctx,text,30).join('')).toBe(text);
  });
  it('renders one image per supplied line without inventing content',()=>{
    const seen=[];const canvas=()=>({getContext:()=>({fillRect(){},fillText:(text)=>seen.push(text),measureText:s=>({width:Array.from(s).length*50})}),toDataURL:()=> 'data:image/png;base64,AA=='});
    const pages=makeImagePages('核对尺寸\n确认材料\n比较费用','paper',canvas);
    expect(pages.map(p=>p.number)).toEqual([1,2,3]);expect(seen).toContain('核对尺寸');expect(seen).toContain('确认材料');expect(seen).toContain('比较费用');
  });
});

it('整句能放进下一页时不在逗号切断，渲染保留每个字并区分问句和示例',()=>{
  const first='字'.repeat(80)+'。',next='如果是你，杯底会刻什么？我会写“常来喝茶”。';
  expect(paginateProse(first+next)).toBe(first+'\n'+next);
  const seen=[],ctx={fillRect(){},measureText:s=>({width:s.length*52}),fillText:s=>seen.push([s,ctx.font])};
  makeImagePages(next,'ink',()=>({getContext:()=>ctx,toDataURL:()=>''}));
  expect(seen.slice(1).map(r=>r[0]).join('')).toBe(next);
  expect(seen[1][1]).not.toBe(seen.at(-1)[1]);
});

it('引语后的逗号不落在正文开头',()=>{
  const printed=[],ctx={fillRect(){},measureText:s=>({width:s.length*62}),fillText:s=>printed.push(s)};
  const quote='如果孩子问“怎么醒的？”，就接着聊这件事。学校的事可以晚点说。';
  makeImagePages(quote,'paper',()=>({getContext:()=>ctx,toDataURL:()=>''}));
  expect(printed.slice(1).join('')).toBe(quote);
  expect(printed.some(line=>/^[，。！？、”]/.test(line))).toBe(false);
});

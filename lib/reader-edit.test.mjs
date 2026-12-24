import {it,expect} from 'vitest';
import {unsupportedVariants,readerEdits,unsupportedMeasurements,expandStoryboard} from './reader-edit.mjs';
import {deliverLeadClosing} from './lead-delivery.mjs';
import {editorialIssues} from './content-editor.mjs';
import {videoChecks} from '../js/video-shots.js';

it('尺寸阈值核对单位和完整数值，不靠子串、待核实资料或泛泛的数字',()=>{
  expect(unsupportedMeasurements('先减去2厘米，再留五毫米。','净深12cm。五毫米待核实')).toEqual(['2厘米','五毫米']);
  expect(unsupportedMeasurements('净深 - 2 CM。','净深需减去2公分。')).toEqual([]);
  expect(unsupportedMeasurements('举例：净宽12cm。是否需要留2毫米？不要固定减去2厘米。')).toEqual([]);
  expect(editorialIssues({body:'盒盖必须留2mm间隙。'},{}).join('')).toContain('2mm');
});
it('获客收尾的二次补写不能引入缺少依据的阈值',()=>{
  const item={body:'看盒盖会不会碰门板。欢迎私信咨询。'};
  const options={goal:'leads',platform:'抖音',customer:{pitch:'厨房收纳'}};
  expect(deliverLeadClosing(item,{...options,nextStep:'量一下盒盖，小于2mm就要换。'})).toContain('末句');
  expect(item.body).not.toContain('2mm');
  expect(deliverLeadClosing(item,{...options,nextStep:'看盒盖是碰门板还是碰铰链？'})).toBe('');
  expect(item.body).toMatch(/碰铰链？$/);
});
it('同一组图卡生成正文、上图文字和分开的画面建议，拒绝漏页',()=>{
  const pages=[{text:'翻到杯底。',visual:'拍杯底'},{text:'刻一句“常来坐坐”。',visual:'拍字'}];
  const result=expandStoryboard({pages},'image');
  expect(result).toMatchObject({script:'翻到杯底。\n\n刻一句“常来坐坐”。',shots:'翻到杯底。\n刻一句“常来坐坐”。',imagePlan:'第1页：拍杯底\n第2页：拍字'});
  expect(()=>expandStoryboard({pages:[...pages,{visual:'只有画面'}]},'image')).toThrow('不完整');
  expect(readerEdits({...result,shots:'如果是你，\n会选哪只？',imagePlan:'P1: a\nP2: b\nP3: c'},'image').join('')).toMatch(/半句话.*页数/);
});
it('新口播按台词时长留停顿，保留较长动作和首尾原话',()=>{
  const scenes=[{visual:'开柜',voice:'先把收纳盒往外挪一点。',seconds:1},{visual:'推入盒子',voice:'推回去。',seconds:6},{visual:'看门板',voice:'哪儿卡住了？'}];
  const result=expandStoryboard({scenes},'video');
  expect(result).toMatchObject({hook:scenes[0].voice,cta:scenes[2].voice,script:scenes.map(s=>s.voice).join('')});
  expect(result.shots).toContain('3-9秒｜推入盒子');
  expect(videoChecks(result)).toEqual({blocks:[],tips:[]});
  expect(readerEdits({shots:'0-20秒｜演示',script:'播'.repeat(135)},'video').join('')).toContain('试读');
});

it('款式名不能支撑性能比较，事实与提问分开',()=>{
  const material='可选蓝釉或白釉。';
  expect(unsupportedVariants('白釉款，刻字更明显。',material)).toHaveLength(1);
  expect(unsupportedVariants('白釉刻字更明显吗？蓝釉或白釉都可选。',material)).toEqual([]);
  expect(unsupportedVariants('白釉刻字更明显。','样品对照中白釉刻字更明显。')).toEqual([]);
});

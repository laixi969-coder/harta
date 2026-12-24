import { describe,it,expect } from 'vitest';
import { productionDocument,missingProductionFields,productionIssues } from './production-workflow.js';
describe('制作稿交付',()=>{
 it('短视频保留开场、口播、分镜、收尾和封面要求',()=>{
  const doc=productionDocument({title:'标题',hook:'先问问题',script:'口播正文',shots:'三个镜头',cta:'收尾问题',cover:'封面',coverLayout:'暖色排版'},'video','抖音');
  for(const text of ['短视频','抖音','先问问题','口播正文','三个镜头','收尾问题','封面','暖色排版'])expect(doc).toContain(text);
 });
 it('图文保留逐页画面建议；直播保留排期、零值、咨询和复盘',()=>{
  const image=productionDocument({script:'量一量',shots:'先关柜门',imagePlan:'第一页的画面',liveReview:'历史备注'},'image','小红书');
  expect(image).toContain('发布正文\n量一量');expect(image).toContain('逐页上图文字\n先关柜门');expect(image).toContain('第一页的画面');
  expect(image).not.toContain('视频开场');expect(image).not.toContain('视频收尾');expect(image).toContain('其他已填写制作字段\n\n直播复盘\n历史备注');
  const live=productionDocument({liveSchedule:'2026-01-01T19:00',liveAttendance:'0',liveInquiries:'5',liveReview:'回看备注'},'live');
  for(const text of ['直播时间\n2026-01-01T19:00','实际进场人数\n0','直播咨询人数（手工统计）\n5','直播复盘\n回看备注'])expect(live).toContain(text);
 });
 it('公众号长文按文章检查和下载，不虚构视频分镜',()=>{
  const fields={title:'厨房怎么选',script:'先核对使用需求。'},doc=productionDocument(fields,'article','公众号');
  expect(doc).toContain('公众号长文');expect(doc).toContain('先核对使用需求');expect(doc).not.toContain('视频开场');expect(missingProductionFields(fields,false,'article')).toEqual([]);expect(productionIssues(fields,false,'公众号',null,'article')).toEqual([]);
 });
});
it('分镜检查定位重叠、反向时间、过密口播和稿件不一致，保留无口播的拍摄方式',()=>{
 const fields={title:'厨房收纳',cover:'先量后买',coverLayout:'主标题',hook:'先拉开柜门',script:'盒子先别买。',cta:'试一下',shots:'0-1秒｜洗车｜口播：今天我们先来洗个车\n0-1秒｜轮胎\n2-1秒｜擦窗'};
 const issues=productionIssues(fields,false,'抖音',null,'video').join(' ');
 expect(issues).toMatch(/第 2 镜.*重叠/);
 expect(issues).toContain('第 3 镜结束时间');
 expect(issues).toMatch(/第 1 镜.*试读/);
 expect(issues).toContain('口播与完整脚本不一致');
 expect(productionIssues({...fields,shots:'00:00–00:03｜推门\n00:03–00:06｜量盒子净宽\n00:06–00:10｜指碰撞处'},false,'抖音',null,'video')).toEqual([]);
});
it('要求制图前检查页数，正文不允许泄露写作指令',()=>{
 const bad=productionIssues({title:'厨房',cover:'橱柜',coverLayout:'底图',script:'引导私信咨询是否适合。语气自然有判断力，不制造焦虑。',shots:Array(11).fill('量净宽').join('\n')},false,'抖音',null,'image');
 expect(bad.join(' ')).toContain('1至10页');expect(bad.join(' ')).toContain('写作指令');
});

it('口播明列两步时核对封面承诺的三点，保留试读和对齐提示',()=>{
 const f={title:'厨房',cover:'量柜子',coverLayout:'大字标题“先查这3点”',hook:'把柜门慢慢合上',script:'第一步量柜门，第二步看铰链。',cta:'量一量',shots:'0-1秒｜柜门｜口播：先把卷尺拿出来。\n1-3秒｜量柜门\n3-5秒｜铰链'};
 const notes=productionIssues(f,false,'抖音',null,'video').join(' ');
 expect(notes).toContain('列出 2 项');expect(notes).toContain('请试读');expect(notes).toContain('第一句话');
 expect(productionIssues({...f,shots:'0-3秒｜洗车\n3-6秒｜装轮胎\n6-10秒｜擦车窗'},false,'抖音',null,'video').join(' ')).toContain('共同的物件或动作');
});

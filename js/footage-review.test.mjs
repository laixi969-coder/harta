import {describe,it,expect} from 'vitest';
import {footageReview,legacyVideoShots} from './video-shots.js';
import {productionDocument} from './production-workflow.js';

describe('本地成片与分镜核对',()=>{
  const shots='0–0.2秒｜合上柜门\n0.2–0.6秒｜停在接触点\n0.6–1秒｜量净宽';
  it('可跳到成片内的镜头，提示截断的最后一镜和完全超出的镜头',()=>{
    const result=footageReview(shots,0.5);
    expect(result).toMatchObject({actual:0.5,planned:1,delta:-0.5});
    expect(result.rows).toMatchObject([
      {start:0,seekable:true,truncated:false},
      {start:0.2,seekable:true,truncated:true},
      {start:0.6,seekable:false,truncated:true},
    ]);
    expect(footageReview(shots,1.8).delta).toBe(0.8);
  });
  it('无时长、未标时间或次序冲突时不推断成片长度差',()=>{
    for(const duration of [null,0,NaN,Infinity]){
      const result=footageReview(shots,duration);
      expect(result.delta).toBeNull();
      expect(result.rows.every(row=>!row.seekable&&!row.truncated)).toBe(true);
    }
    for(const raw of ['','镜头一：看柜门',shots+'\n补拍','0–2秒｜开柜\n1–3秒｜合柜','2–1秒｜开柜']){
      expect(footageReview(raw,4)).toMatchObject({planned:null,delta:null});
    }
  });
  it('旧稿只读取分镜段，避免重复统计首镜或把口播中的数字当成时长',()=>{
    const notes=productionDocument({script:'先测量12厘米。',shots},'video','抖音');
    expect(legacyVideoShots(notes)).toBe(shots);
    expect(legacyVideoShots(notes.replace(/\n视频分镜\n/,'\n画面与分镜 / 图文逐页内容\n'))).toBe(shots);
    expect(legacyVideoShots('制作说明\n0–2秒｜示例')).toBe('');
    expect(legacyVideoShots(notes+'\n\n视频分镜\n另一份')).toBe('');
  });
});

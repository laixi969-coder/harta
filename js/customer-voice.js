// Keep full evidence for audit. Only use the speaker's own clauses to infer
// intent. A quoted question or a condition cannot confirm a commitment.
export function customerVoice(value=''){
  const text=String(value).normalize('NFKC');
  const clauses=text
    .replace(/((?:朋友|同事|客户|对方|别人|[他她]们?)(?:说|问))[,，]\s*(?!我(?:自己|想|要|也|需要))/g,'$1')
    .replace(/(?<=\d),(?=\d{3})/g,'').replace(/“[^”]*”|「[^」]*」|"[^"]*"/g,' ').split(/[，,。；;\n]/);
  const own=clauses.filter(s=>!/(?:听说|转述|(?:看到|看了|看完|观).{0,25}(?:的帖子|的贴子|的评论|的发言|有感)|(?:朋友|同事|老板|别人|客户|对方|家人|同学|[他她]们?)(?:也|刚才|在)?(?:说|问|表示|觉得|不想买|不需要|想买|要买|的?预算))/.test(s)).join('，');
  const conditional=/如果|假如|(?<!主|需)要是|倘若|万一|除非|的话|才(?:会)?(?:买|订|签|下单)|(?:能|支持|免费|符合).{0,12}就(?:买|订|签|下单)|(?:通过|确认|同意|批准|验收)后再/.test(own);
  return {own,conditional};
}

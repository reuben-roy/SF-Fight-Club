export const cues = [
  ["habit",0,[
    [0,2.1,"One gives you a Japanese lesson."],
    [2.2,4.2,"The other gives you a recording studio."],
    [4.28,5.61,"Both are free."],
    [5.94,8.36,"Tonight, the toughest question in the ring"],
    [8.44,10.72,"is worth exactly one dollar."],
    [11.13,12.12,"Who pays it?"],
  ]],
  ["habit-A",12.5,[
    [.1,1.56,"See that character?"],
    [1.97,4.08,"Three trees make a forest."],
    [4.63,7.22,"We teach you how to take kanji apart,"],
    [7.4,9.52,"then bring each one back when you need it."],
  ]],
  ["habit-B",22.25,[
    [.1,1.92,"You’ve got a melody in your head."],
    [2,3.25,"Open a studio,"],
    [3.31,4.32,"record it,"],
    [4.4,5.36,"mix it,"],
    [5.52,6.78,"take it with you."],
    [6.9,8.18,"There’s no subscription."],
  ]],
  ["habit-3",31,[
    [.1,1.84,"I’ll give you the revenue point."],
    [2,4.22,"But once your songs, your edits,"],
    [4.29,5.97,"your whole mix live here,"],
    [6.2,7.94,"leaving gets expensive."],
  ]],
  ["habit-4",39.5,[
    [.1,3,"You built an exit into the product."],
    [3.3,6.2,"If I can take my project to Ableton,"],
    [6.4,8.2,"how hard is it to leave?"],
  ]],
  ["opening",48.25,[
    [0,1.36,"First impressions."],
    [1.57,3.39,"Pick a corner and tell us"],
    [3.47,5.12,"what could change your mind."],
  ]],
] as const;
const speakers: Record<typeof cues[number][0],string> = {
  habit:"Announcer", "habit-A":"Kanly", "habit-B":"Device", "habit-3":"Device", "habit-4":"Kanly", opening:"Announcer",
};
export const captions = cues.flatMap(([clip,offset,lines]) =>
  lines.map(([start,end,text],i) => ({ start: start + offset, end: end + offset, text, speaker:i === 0 ? speakers[clip] : "" })));
export const transcript = cues.map(([clip,,lines]) => ({
  speaker: speakers[clip], words: lines.map(([, ,line]) => line).join(" "),
}));

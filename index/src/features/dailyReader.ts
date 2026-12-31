/** Original parallel mini-readings for Flash Kanji. Each story deliberately keeps
 * the same event across N5–N1. A bracket marks a curated lexical expression. */
export const readerLevels = ["N5", "N4", "N3", "N2", "N1"] as const;
export type ReaderLevel = typeof readerLevels[number];
type Label = { ru: string; en: string };
type Word = { id: string; text: string; reading: string; meaning: Label };
type Passage = { jp: string; translation: Label; words: Word[] };
type Story = { id: string; title: Label; levels: Record<ReaderLevel, Passage> };
const label = (ru: string, en: string): Label => ({ ru, en });
const w = (id: string, text: string, reading: string, ru: string, en: string): Word => ({ id, text, reading, meaning: label(ru, en) });
const p = (jp: string, ru: string, en: string, words: Word[]): Passage => ({ jp, translation: label(ru, en), words });
export const readerStories: Story[] = [
  { id: "station", title: label("Поезд до города", "The train into town"), levels: {
    N5: p("[朝]、エヴァは[駅]へ行きました。[電車]が来ました。エヴァは[友だち]と町へ行きました。", "Утром Ева пошла на станцию. Пришла электричка. Ева поехала с другом в город.", "In the morning Eva went to the station. The train arrived. Eva went into town with a friend.", [
      w("morning", "朝", "あさ", "утро", "morning"), w("station", "駅", "えき", "станция", "station"), w("train", "電車", "でんしゃ", "поезд, электричка", "train"), w("friend", "友だち", "ともだち", "друг", "friend") ]),
    N4: p("エヴァは友だちと町へ[出かける]ことにしました。[駅前]で待ち合わせて、電車が[到着]すると、二人は一緒に[乗り込みました]。", "Ева решила поехать с другом в город. Они встретились перед станцией: когда поезд прибыл, вдвоём сели в него.", "Eva decided to go into town with a friend. They met in front of the station, and when the train arrived they boarded together.", [
      w("goout", "出かける", "でかける", "выходить, отправляться", "go out"), w("stationfront", "駅前", "えきまえ", "перед станцией", "in front of the station"), w("arrival", "到着", "とうちゃく", "прибытие", "arrival"), w("boarded", "乗り込みました", "のりこみました", "сели внутрь (в транспорт)", "boarded") ]),
    N3: p("友人と町へ向かう予定だったエヴァは、朝早く駅へ足を運んだ。[待ち合わせ]の時間に[間に合い]、電車がホームに入ると、二人は[車内]へ。窓から見える[景色]が少しずつ変わっていった。", "Ева, собиравшаяся в город с другом, рано утром отправилась на станцию. Они успели к встрече и сели в поезд. Вид за окном постепенно менялся.", "Planning to head into town with a friend, Eva went to the station early. They made their rendezvous and boarded the train. The view outside gradually changed.", [
      w("rendezvous", "待ち合わせ", "まちあわせ", "договорённая встреча", "rendezvous"), w("intime", "間に合い", "まにあい", "успевать вовремя", "make it in time"), w("insidecar", "車内", "しゃない", "внутри вагона", "inside a train car"), w("scenery", "景色", "けしき", "пейзаж, вид", "scenery") ]),
    N2: p("朝の駅には通勤客が[行き交っていた]。友人と[落ち合った]エヴァは、目当ての電車に[乗り合わせた]。車窓を[眺めながら]、二人は町での予定を話し合った。", "На утренней станции сновали люди, ехавшие на работу. Ева встретилась с другом, и они сели на нужный поезд. Глядя из окна вагона, они обсуждали планы в городе.", "Commuters passed one another at the morning station. Eva met her friend and they took the train they had intended to catch. Looking out the train window, they discussed their plans in town.", [
      w("passbackforth", "行き交っていた", "いきかっていた", "сновали, проходили мимо друг друга", "were passing back and forth"), w("meetup", "落ち合った", "おちあった", "встретились", "met up"), w("ridewith", "乗り合わせた", "のりあわせた", "сели вместе в один транспорт", "rode together"), w("gazing", "眺めながら", "ながめながら", "глядя, любуясь", "while gazing") ]),
    N1: p("朝の駅には、足早に[往来]する通勤客の姿があった。約束どおり友人と[合流]したエヴァは、町へ向かう電車に乗った。車窓から移りゆく風景を[見やり]つつ、二人はその日の[行程]を思い描いた。", "На утренней станции быстро проходили люди, спешившие на работу. Как и договаривались, Ева встретилась с другом, и они сели в поезд до города. Глядя на сменяющиеся виды, двое представляли себе маршрут на этот день.", "At the morning station hurried commuters came and went. As arranged, Eva joined her friend and boarded a train into town. As they looked at the changing landscape, they envisioned their itinerary for the day.", [
      w("comingsgoings", "往来", "おうらい", "движение туда-сюда", "comings and goings"), w("joinup", "合流", "ごうりゅう", "соединение, встреча", "joining up"), w("looktowards", "見やり", "みやり", "посмотреть в сторону", "look toward"), w("itinerary", "行程", "こうてい", "маршрут, ход поездки", "itinerary") ])
  }},
  { id: "library", title: label("Книга для Леи", "A book for Lea"), levels: {
    N5: p("レアは[本]を[読みます]。[図書館]へ行って、[日本語]の本を借りました。家で本を読みました。", "Лея читает книги. Она пошла в библиотеку и взяла книгу на японском. Дома прочитала её.", "Lea reads books. She went to the library and borrowed a Japanese book. She read it at home.", [
      w("book", "本", "ほん", "книга", "book"), w("reads", "読みます", "よみます", "читать", "read"), w("library", "図書館", "としょかん", "библиотека", "library"), w("japanese", "日本語", "にほんご", "японский язык", "Japanese language") ]),
    N4: p("レアは日本語の本を読んでみたくなりました。図書館で[面白そうな]本を[選び]、[借りる]ことにしました。家に帰って、[最後]まで読みました。", "Лея захотела попробовать прочитать книгу на японском. В библиотеке выбрала интересную на вид книгу и решила взять её. Вернувшись домой, прочитала до конца.", "Lea wanted to try reading a Japanese book. At the library she chose an interesting-looking one and decided to borrow it. She returned home and read to the end.", [
      w("interestinglooking", "面白そうな", "おもしろそうな", "выглядящий интересным", "interesting-looking"), w("choose", "選び", "えらび", "выбирать", "choose"), w("borrow", "借りる", "かりる", "брать взаймы", "borrow"), w("end", "最後", "さいご", "конец", "end") ]),
    N3: p("日本語の[読解]力を伸ばしたいレアは図書館へ向かった。棚を見て回るうちに[自分向き]の本を見つけ、[貸し出し]の手続きをした。帰宅後、辞書を引きながら[読み終えた]。", "Лея хотела развить навык чтения по-японски и пошла в библиотеку. Осмотрев полки, нашла подходящую ей книгу и оформила выдачу. Дома дочитала её, пользуясь словарём.", "Lea wanted to improve Japanese reading comprehension and went to the library. Looking over the shelves, she found a suitable book and checked it out. At home she read it to the end, consulting a dictionary.", [
      w("comprehension", "読解", "どっかい", "понимание прочитанного", "reading comprehension"), w("suitable", "自分向き", "じぶんむき", "подходящий себе", "suited to oneself"), w("checkout", "貸し出し", "かしだし", "выдача напрокат", "lending"), w("readtoend", "読み終えた", "よみおえた", "дочитала", "finished reading") ]),
    N2: p("日本語の読解力を高める[一環]として、レアは図書館で[手頃な]本を選んだ。貸し出しを済ませ、帰宅後は難しい表現の意味を[確かめつつ]、根気よく[読み進めた]。", "В рамках работы над чтением по-японски Лея выбрала в библиотеке доступную по сложности книгу. Оформив выдачу, дома она терпеливо продвигалась по тексту, уточняя значения сложных выражений.", "As part of improving her comprehension, Lea selected a manageable book at the library. Having checked it out, she patiently read on at home while verifying difficult expressions.", [
      w("partof", "一環", "いっかん", "часть общего процесса", "part of a larger process"), w("manageable", "手頃な", "てごろな", "подходящий, посильный", "manageable"), w("whilechecking", "確かめつつ", "たしかめつつ", "попутно проверяя", "while checking"), w("readon", "読み進めた", "よみすすめた", "продвигалась в чтении", "read on") ]),
    N1: p("日本語の読解力を[養うべく]、レアは図書館で自らの水準に見合う一冊を[物色した]。借り受けた書物は、帰宅後に難解な語句を[吟味]しながら、[丹念に]読み通した。", "Стремясь развить понимание японского текста, Лея поискала в библиотеке книгу своего уровня. Вернувшись домой, внимательно прочла взятое издание, вдумчиво разбирая сложные выражения.", "Seeking to cultivate Japanese reading comprehension, Lea searched the library for a book suited to her level. At home she read the borrowed volume carefully, examining difficult expressions.", [
      w("tocultivate", "養うべく", "やしなうべく", "с целью развить", "in order to cultivate"), w("lookfor", "物色した", "ぶっしょくした", "подыскивала", "searched for"), w("scrutiny", "吟味", "ぎんみ", "тщательное рассмотрение", "scrutiny"), w("carefully", "丹念に", "たんねんに", "тщательно, внимательно", "meticulously") ])
  }}
];

export function getReaderPassage(storyId: string, level: string) {
  const story = readerStories.find(s => s.id === storyId);
  if (!story || !readerLevels.includes(level as ReaderLevel)) return null;
  return { story, level: level as ReaderLevel, passage: story.levels[level as ReaderLevel] };
}

export function readerSegments(passage: Passage): { text: string; word?: Word }[] {
  return passage.jp.split(/(\[[^\]]+\])/gu).filter(Boolean).map(part => {
    const text = part.startsWith("[") && part.endsWith("]") ? part.slice(1, -1) : part;
    const word = part.startsWith("[") ? passage.words.find(item => item.text === text) : undefined;
    return word ? { text, word } : { text };
  });
}
export function readerCompletionKey(storyId: string, level: string) {
  return `${storyId}:${level}`;
}
export function makeReaderExercises(storyId: string, level: string) {
  const selected = getReaderPassage(storyId, level);
  if (!selected) return [];
  const { story, passage } = selected;
  return passage.words.map((word) => {
    const id = `reader-${story.id}-${selected.level.toLowerCase()}-${word.id}`;
    const question = {
      id: id + "-meaning", prompt: label(`Что означает «${word.text}»?`, `What does “${word.text}” mean?`), answer: word.id,
      options: passage.words.map(option => ({ value: option.id, label: option.meaning }))
    };
    return {
      id, kind: "question", level: selected.level, sourceKind: "daily-reader", sourceId: readerCompletionKey(story.id, selected.level),
      sourceTitle: story.title, title: story.title, jp: word.text, reading: word.reading,
      translationRu: word.meaning.ru, translationEn: word.meaning.en, question, questions: [question]
    };
  });
}
export const dailyReaderExercises = readerStories.flatMap(story => readerLevels.flatMap(level => makeReaderExercises(story.id, level)));

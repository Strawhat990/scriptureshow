import type { BookInfo, BookListLang } from './types'

// All 66 canonical books with English, Tamil script, Romanized Tanglish aliases,
// common phonetic typos, categories (matching BibleShow.css), and KJV versification.
export const BIBLE_BOOKS: BookInfo[] = [
  { id: 1, enName: 'Genesis', enShort: 'Gen', taName: 'ஆதியாகமம்', taShort: 'ஆதி', testament: 'OT', category: 'law',
    chapterCounts: [31,25,24,26,32,22,24,22,29,32,32,20,18,24,21,16,27,33,38,18,34,24,20,67,34,35,46,22,35,43,55,32,20,31,29,43,36,30,23,23,57,38,34,34,28,34,31,22,33,26],
    aliases: ['gen','ge','gn','genesis','genisis','ஆதி','ஆதியாகமம்','ஜெனிசிஸ்','aathiyagamam','athiyagamam','adhiyagamam'] },
  { id: 2, enName: 'Exodus', enShort: 'Exod', taName: 'யாத்திராகமம்', taShort: 'யாத்', testament: 'OT', category: 'law',
    chapterCounts: [22,25,22,31,23,30,25,32,35,29,10,51,22,31,27,36,16,27,25,26,36,31,33,18,40,37,21,43,46,38,18,35,23,35,35,38,29,31,43,38],
    aliases: ['exod','exo','ex','exodus','exodous','யாத்','யாத்திராகமம்','எக்சோடஸ்','எக்ஸோடஸ்','yathiragamam','yaathiragamam'] },
  { id: 3, enName: 'Leviticus', enShort: 'Lev', taName: 'லேவியராகமம்', taShort: 'லேவி', testament: 'OT', category: 'law',
    chapterCounts: [17,16,17,35,19,30,38,36,24,20,47,8,59,57,33,34,16,30,37,27,24,33,44,23,55,46,34],
    aliases: ['lev','le','lv','leviticus','levitcus','லேவி','லேவியராகமம்','லெவிடிக்கஸ்','leviyaragamam'] },
  { id: 4, enName: 'Numbers', enShort: 'Num', taName: 'எண்ணாகமம்', taShort: 'எண்', testament: 'OT', category: 'law',
    chapterCounts: [54,34,51,49,31,27,89,26,23,36,35,16,33,45,41,50,13,32,22,29,35,41,30,25,18,65,23,31,40,16,54,42,56,29,34,13],
    aliases: ['num','nu','nm','nb','numbers','number','எண்','எண்ணாகமம்','நம்பர்ஸ்','ennagamam'] },
  { id: 5, enName: 'Deuteronomy', enShort: 'Deut', taName: 'உபாகமம்', taShort: 'உபா', testament: 'OT', category: 'law',
    chapterCounts: [46,37,29,49,33,25,26,20,29,22,32,32,18,29,23,22,20,22,21,20,23,30,25,22,19,19,26,68,29,20,30,52,29,12],
    aliases: ['deut','deu','de','dt','deuteronomy','deutronomy','உபா','உபாகமம்','டியூட்ரானமி','upagamam','ubagamam'] },
  { id: 6, enName: 'Joshua', enShort: 'Josh', taName: 'யோசுவா', taShort: 'யோசு', testament: 'OT', category: 'history',
    chapterCounts: [18,24,17,24,15,27,26,35,27,43,23,24,33,15,63,10,18,28,51,9,45,34,16,33],
    aliases: ['josh','jos','jsh','joshua','யோசு','யோசுவா','yosuva','yoshua'] },
  { id: 7, enName: 'Judges', enShort: 'Judg', taName: 'நியாயாதிபதிகள்', taShort: 'நியா', testament: 'OT', category: 'history',
    chapterCounts: [36,23,31,24,31,40,25,35,57,18,40,15,25,20,20,31,13,31,30,48,25],
    aliases: ['judg','jdg','jg','jdgs','judges','நியா','நியாயாதிபதிகள்','niyayathipathigal'] },
  { id: 8, enName: 'Ruth', enShort: 'Ruth', taName: 'ரூத்', taShort: 'ரூத்', testament: 'OT', category: 'history',
    chapterCounts: [22,23,18,22],
    aliases: ['ruth','rut','rth','ரூத்','rooth'] },
  { id: 9, enName: '1 Samuel', enShort: '1 Sam', taName: '1 சாமுவேல்', taShort: '1 சாமு', testament: 'OT', category: 'history',
    chapterCounts: [28,36,21,22,12,21,17,22,27,27,15,25,23,52,35,23,58,30,24,42,15,23,29,22,44,25,12,25,11,31,13],
    aliases: ['1sam','1 sam','1sa','1 samuel','first samuel','one samuel','i samuel','1 சாமு','1 சாமுவேல்','முதலாம் சாமுவேல்','1 samuvel','mudhal samuvel'] },
  { id: 10, enName: '2 Samuel', enShort: '2 Sam', taName: '2 சாமுவேல்', taShort: '2 சாமு', testament: 'OT', category: 'history',
    chapterCounts: [27,32,39,12,25,23,29,18,13,19,27,31,39,33,37,23,29,33,43,26,22,51,39,25],
    aliases: ['2sam','2 sam','2sa','2 samuel','second samuel','two samuel','ii samuel','2 சாமு','2 சாமுவேல்','இரண்டாம் சாமுவேல்','2 samuvel','irandam samuvel'] },
  { id: 11, enName: '1 Kings', enShort: '1 Kgs', taName: '1 இராஜாக்கள்', taShort: '1 இரா', testament: 'OT', category: 'history',
    chapterCounts: [53,46,28,34,18,38,51,66,28,29,43,33,34,31,34,34,24,46,21,43,29,53],
    aliases: ['1kgs','1 kgs','1ki','1 king','1 kings','first kings','one kings','i kings','1 இரா','1 இராஜாக்கள்','1 rajakkal','1 irajakkal'] },
  { id: 12, enName: '2 Kings', enShort: '2 Kgs', taName: '2 இராஜாக்கள்', taShort: '2 இரா', testament: 'OT', category: 'history',
    chapterCounts: [18,25,27,44,27,33,20,29,37,36,21,21,25,29,38,20,41,37,37,21,26,20,37,20,30],
    aliases: ['2kgs','2 kgs','2ki','2 king','2 kings','second kings','two kings','ii kings','2 இரா','2 இராஜாக்கள்','2 rajakkal','2 irajakkal'] },
  { id: 13, enName: '1 Chronicles', enShort: '1 Chr', taName: '1 நாளாகமம்', taShort: '1 நாளா', testament: 'OT', category: 'history',
    chapterCounts: [54,55,24,43,26,81,40,40,44,14,47,40,14,17,29,43,27,17,19,8,30,19,32,31,31,32,34,21,30],
    aliases: ['1chr','1 chr','1ch','1 chronicles','1 chronicle','first chronicles','one chronicles','1 நாளா','1 நாளாகமம்','1 nalagamam','1 naalagamam'] },
  { id: 14, enName: '2 Chronicles', enShort: '2 Chr', taName: '2 நாளாகமம்', taShort: '2 நாளா', testament: 'OT', category: 'history',
    chapterCounts: [17,18,17,22,14,42,22,18,31,19,23,16,22,15,19,14,19,34,11,37,20,12,21,27,28,23,9,27,36,27,21,33,25,33,27,23],
    aliases: ['2chr','2 chr','2ch','2 chronicles','2 chronicle','second chronicles','two chronicles','2 நாளா','2 நாளாகமம்','2 nalagamam','2 naalagamam'] },
  { id: 15, enName: 'Ezra', enShort: 'Ezra', taName: 'எஸ்றா', taShort: 'எஸ்றா', testament: 'OT', category: 'history',
    chapterCounts: [11,70,13,24,17,22,28,36,15,44],
    aliases: ['ezra','ezr','எஸ்றா','esra','ezra'] },
  { id: 16, enName: 'Nehemiah', enShort: 'Neh', taName: 'நெகேமியா', taShort: 'நெகே', testament: 'OT', category: 'history',
    chapterCounts: [11,20,32,23,19,19,73,18,38,39,36,47,31],
    aliases: ['neh','ne','nehemiah','நெகே','நெகேமியா','negemiya','nehemiya'] },
  { id: 17, enName: 'Esther', enShort: 'Esth', taName: 'எஸ்தர்', taShort: 'எஸ்தர்', testament: 'OT', category: 'history',
    chapterCounts: [22,23,15,17,14,14,10,17,32,3],
    aliases: ['esth','est','es','esther','ester','எஸ்தர்','esther'] },
  { id: 18, enName: 'Job', enShort: 'Job', taName: 'யோபு', taShort: 'யோபு', testament: 'OT', category: 'wisdom',
    chapterCounts: [22,13,26,21,27,30,21,22,35,22,20,25,28,22,35,22,16,21,29,29,34,30,17,25,6,14,23,28,25,31,40,22,33,37,16,33,24,41,30,24,34,17],
    aliases: ['job','jb','யோபு','yobu','yopu'] },
  { id: 19, enName: 'Psalms', enShort: 'Ps', taName: 'சங்கீதம்', taShort: 'சங்', testament: 'OT', category: 'wisdom',
    chapterCounts: [6,12,8,8,12,10,17,9,20,18,7,8,6,7,5,11,15,50,14,9,13,31,6,10,22,12,14,9,11,12,24,11,22,22,28,12,40,22,13,17,13,11,5,26,17,11,9,14,20,23,19,9,6,7,23,13,11,11,17,12,8,12,11,10,13,20,7,35,36,5,24,20,28,23,10,12,20,72,13,19,16,8,18,12,13,17,7,18,52,17,16,15,5,23,11,13,12,9,9,5,8,28,22,35,45,48,43,13,31,7,10,10,9,8,18,19,2,29,176,7,8,9,4,8,5,6,5,6,8,8,3,18,3,3,21,26,9,8,24,13,10,7,12,15,21,10,20,14,9,6],
    aliases: ['ps','psa','psm','pss','psalm','psalms','pslams','psam','psams','salm','salms','சங்','சங்கீதம்','சங்கீதங்கள்','சங்கீதம','சாம்ஸ்','ஸாம்ஸ்','பிசாம்ஸ்','sangitham','sangeetham','sankeetham','sangeedam'] },
  { id: 20, enName: 'Proverbs', enShort: 'Prov', taName: 'நீதிமொழிகள்', taShort: 'நீதி', testament: 'OT', category: 'wisdom',
    chapterCounts: [33,22,35,27,23,35,27,36,18,32,31,28,25,35,33,33,28,24,29,30,31,29,35,34,28,28,27,28,27,33,31],
    aliases: ['prov','pro','pr','prv','proverb','proverbs','நீதி','நீதிமொழிகள்','நீதிமொழி','ப்ரோவெர்ப்ஸ்','புரோவெர்ப்ஸ்','neethimozhigal','neethimoligal','neethimoli'] },
  { id: 21, enName: 'Ecclesiastes', enShort: 'Eccl', taName: 'பிரசங்கி', taShort: 'பிரச', testament: 'OT', category: 'wisdom',
    chapterCounts: [18,26,22,16,20,12,29,17,18,20,10,14],
    aliases: ['eccl','ecc','ec','eccles','ecclesiastes','பிரச','பிரசங்கி','pirasangi','prasangi'] },
  { id: 22, enName: 'Song of Solomon', enShort: 'Song', taName: 'உன்னதப்பாட்டு', taShort: 'உன்ன', testament: 'OT', category: 'wisdom',
    chapterCounts: [17,17,11,16,16,13,13,14],
    aliases: ['song','sos','so','cant','canticles','song of solomon','song of songs','songs','உன்ன','உன்னதப்பாட்டு','unnathapattu','unnadappattu'] },
  { id: 23, enName: 'Isaiah', enShort: 'Isa', taName: 'ஏசாயா', taShort: 'ஏசா', testament: 'OT', category: 'prophet1',
    chapterCounts: [31,22,26,6,30,13,25,22,21,34,16,6,22,32,9,14,14,7,25,6,17,25,18,23,12,21,13,29,24,33,9,20,24,17,10,22,38,22,8,31,29,25,28,28,25,13,15,22,26,11,23,15,12,17,13,12,21,14,21,22,11,12,19,12,25,24],
    aliases: ['isa','is','isaiah','isiah','esaiah','ஏசா','ஏசாயா','இசாயா','ஐசாயா','esaya','yesaya','yeesaya'] },
  { id: 24, enName: 'Jeremiah', enShort: 'Jer', taName: 'எரேமியா', taShort: 'எரே', testament: 'OT', category: 'prophet1',
    chapterCounts: [19,37,25,31,31,30,34,22,26,25,23,17,27,22,21,21,27,23,15,18,14,30,40,10,38,24,22,17,32,24,40,44,26,22,19,32,21,28,18,16,18,22,13,30,5,28,7,47,39,46,64,34],
    aliases: ['jer','je','jr','jeremiah','jeremia','எரே','எரேமியா','ஜெரமியா','ஜெரேமியா','eremiya','yeremiya'] },
  { id: 25, enName: 'Lamentations', enShort: 'Lam', taName: 'புலம்பல்', taShort: 'புல', testament: 'OT', category: 'prophet1',
    chapterCounts: [22,22,66,22,22],
    aliases: ['lam','la','lamentations','lamentation','புல','புலம்பல்','pulambal'] },
  { id: 26, enName: 'Ezekiel', enShort: 'Ezek', taName: 'எசேக்கியேல்', taShort: 'எசே', testament: 'OT', category: 'prophet1',
    chapterCounts: [28,10,27,17,17,14,27,18,11,22,25,28,23,23,8,63,24,32,14,49,32,31,49,27,17,21,36,26,21,26,18,32,33,31,15,38,28,23,29,49,26,20,27,31,25,24,23,35],
    aliases: ['ezek','eze','ezk','ezekiel','ezekial','எசே','எசேக்கியேல்','எசெக்கியேல்','எசிகியேல்','எசேக்கியல்','esekkiyel','ezekkiyel'] },
  { id: 27, enName: 'Daniel', enShort: 'Dan', taName: 'தானியேல்', taShort: 'தானி', testament: 'OT', category: 'prophet1',
    chapterCounts: [21,49,30,37,31,28,28,27,27,21,45,13],
    aliases: ['dan','da','dn','daniel','danial','தானி','தானியேல்','டேனியல்','thaniyel','daniyel'] },
  { id: 28, enName: 'Hosea', enShort: 'Hos', taName: 'ஓசியா', taShort: 'ஓசி', testament: 'OT', category: 'prophet2',
    chapterCounts: [11,23,5,19,15,11,16,14,17,15,12,14,16,9],
    aliases: ['hos','ho','hosea','ஓசி','ஓசியா','osiya'] },
  { id: 29, enName: 'Joel', enShort: 'Joel', taName: 'யோவேல்', taShort: 'யோவே', testament: 'OT', category: 'prophet2',
    chapterCounts: [20,32,21],
    aliases: ['joel','joe','jl','யோவே','யோவேல்','yovel'] },
  { id: 30, enName: 'Amos', enShort: 'Amos', taName: 'ஆமோஸ்', taShort: 'ஆமோ', testament: 'OT', category: 'prophet2',
    chapterCounts: [15,16,15,13,27,14,17,14,15],
    aliases: ['amos','amo','am','ஆமோ','ஆமோஸ்','aamos'] },
  { id: 31, enName: 'Obadiah', enShort: 'Obad', taName: 'ஒபதியா', taShort: 'ஒப', testament: 'OT', category: 'prophet2',
    chapterCounts: [21],
    aliases: ['obad','oba','ob','obadiah','ஒப','ஒபதியா','obathiya'] },
  { id: 32, enName: 'Jonah', enShort: 'Jonah', taName: 'யோனா', taShort: 'யோனா', testament: 'OT', category: 'prophet2',
    chapterCounts: [17,10,10,11],
    aliases: ['jonah','jnh','jon','யோனா','yona'] },
  { id: 33, enName: 'Micah', enShort: 'Mic', taName: 'மீகா', taShort: 'மீகா', testament: 'OT', category: 'prophet2',
    chapterCounts: [16,13,12,13,15,16,20],
    aliases: ['mic','mc','micah','மீகா','meega','meeka'] },
  { id: 34, enName: 'Nahum', enShort: 'Nah', taName: 'நாகூம்', taShort: 'நாகூ', testament: 'OT', category: 'prophet2',
    chapterCounts: [15,13,19],
    aliases: ['nah','na','nahum','நாகூ','நாகூம்','nagoom'] },
  { id: 35, enName: 'Habakkuk', enShort: 'Hab', taName: 'ஆபகூக்', taShort: 'ஆப', testament: 'OT', category: 'prophet2',
    chapterCounts: [17,20,19],
    aliases: ['hab','hb','habakkuk','habakuk','ஆப','ஆபகூக்','aabakook'] },
  { id: 36, enName: 'Zephaniah', enShort: 'Zeph', taName: 'செப்பனியா', taShort: 'செப்', testament: 'OT', category: 'prophet2',
    chapterCounts: [18,15,20],
    aliases: ['zeph','zep','zp','zephaniah','செப்','செப்பனியா','seppaniya'] },
  { id: 37, enName: 'Haggai', enShort: 'Hag', taName: 'ஆகாய்', taShort: 'ஆகா', testament: 'OT', category: 'prophet2',
    chapterCounts: [15,23],
    aliases: ['hag','hg','haggai','ஆகா','ஆகாய்','aagai','hagai'] },
  { id: 38, enName: 'Zechariah', enShort: 'Zech', taName: 'சகரியா', taShort: 'சக', testament: 'OT', category: 'prophet2',
    chapterCounts: [21,13,10,14,11,15,14,23,17,12,17,14,9,21],
    aliases: ['zech','zec','zc','zechariah','zachariah','சக','சகரியா','sagariya','sakariya'] },
  { id: 39, enName: 'Malachi', enShort: 'Mal', taName: 'மல்கியா', taShort: 'மல்', testament: 'OT', category: 'prophet2',
    chapterCounts: [14,17,18,6],
    aliases: ['mal','ml','malachi','malaki','மல்','மல்கியா','malkiya','malgiya'] },
  { id: 40, enName: 'Matthew', enShort: 'Matt', taName: 'மத்தேயு', taShort: 'மத்', testament: 'NT', category: 'gospel',
    chapterCounts: [25,23,17,25,48,34,29,34,38,42,30,50,58,36,39,28,27,35,30,34,46,46,39,51,46,75,66,20],
    aliases: ['matt','mat','mt','matthew','mathew','matthre','mathrew','mattheu','mathu','mathyu','மத்','மத்தேயு','மத்தேஉ','மத்தை','மத்தாயு','மேத்யூ','மேத்த்யூ','மேத்தியூ','matheyu','mattheyu','mathaiyu'] },
  { id: 41, enName: 'Mark', enShort: 'Mark', taName: 'மாற்கு', taShort: 'மாற்', testament: 'NT', category: 'gospel',
    chapterCounts: [45,28,35,41,43,56,37,38,50,52,33,44,37,72,47,20],
    aliases: ['mark','mrk','mk','mr','marc','மாற்','மாற்கு','மார்க்','marku','maarku'] },
  { id: 42, enName: 'Luke', enShort: 'Luke', taName: 'லூக்கா', taShort: 'லூக்', testament: 'NT', category: 'gospel',
    chapterCounts: [80,52,38,44,39,49,50,56,62,42,54,59,35,35,32,31,37,43,48,47,38,71,56,53],
    aliases: ['luke','luk','lk','luc','luka','லூக்','லூக்கா','லுக்கா','லூக்','lukka','lookka'] },
  { id: 43, enName: 'John', enShort: 'John', taName: 'யோவான்', taShort: 'யோவா', testament: 'NT', category: 'gospel',
    chapterCounts: [51,25,36,54,47,71,53,59,41,42,57,50,38,31,27,33,26,40,42,31,25],
    aliases: ['john','jhn','jn','joh','jon','yowan','யோவா','யோவான்','யோவன்','ஜான்','ஜோன்','yovan','yohaan','yowaan'] },
  { id: 44, enName: 'Acts', enShort: 'Acts', taName: 'அப்போஸ்தலர்', taShort: 'அப்', testament: 'NT', category: 'gospel',
    chapterCounts: [26,47,26,37,42,15,60,40,43,48,30,25,52,28,41,40,34,28,41,38,40,30,35,27,27,32,44,31],
    aliases: ['acts','act','ac','ax','அப்','அப்போஸ்தலர்','அப்போஸ்தலர் நடபடிகள்','அப்போஸ்தலருடைய நடபடிகள்','அப்போஸ்தலர்கள்','ஆக்ட்ஸ்','apposthalar','apostalar'] },
  { id: 45, enName: 'Romans', enShort: 'Rom', taName: 'ரோமர்', taShort: 'ரோம', testament: 'NT', category: 'paul',
    chapterCounts: [32,29,31,25,21,23,25,39,33,21,36,21,14,23,33,27],
    aliases: ['rom','ro','rm','roman','romans','ரோம','ரோமர்','ரோமர்கள்','ரோமன்ஸ்','romar'] },
  { id: 46, enName: '1 Corinthians', enShort: '1 Cor', taName: '1 கொரிந்தியர்', taShort: '1 கொரி', testament: 'NT', category: 'paul',
    chapterCounts: [31,16,23,21,13,20,40,13,27,33,34,31,13,40,58,24],
    aliases: ['1cor','1 cor','1co','1 corinthians','1 corinthian','1 corintians','first corinthians','one corinthians','i corinthians','1 கொரி','1 கொரிந்தியர்','1 கொரிந்தியர்கள்','1 கொரிந்தியன்ஸ்','முதலாம் கொரிந்தியர்','1 korithiyar','1 korinthiyar'] },
  { id: 47, enName: '2 Corinthians', enShort: '2 Cor', taName: '2 கொரிந்தியர்', taShort: '2 கொரி', testament: 'NT', category: 'paul',
    chapterCounts: [24,17,18,18,21,18,16,24,15,18,33,21,14],
    aliases: ['2cor','2 cor','2co','2 corinthians','2 corinthian','2 corintians','second corinthians','two corinthians','ii corinthians','2 கொரி','2 கொரிந்தியர்','2 கொரிந்தியர்கள்','2 கொரிந்தியன்ஸ்','இரண்டாம் கொரிந்தியர்','2 korithiyar','2 korinthiyar'] },
  { id: 48, enName: 'Galatians', enShort: 'Gal', taName: 'கலாத்தியர்', taShort: 'கலா', testament: 'NT', category: 'paul',
    chapterCounts: [24,21,29,31,26,18],
    aliases: ['gal','ga','galatian','galatians','கலா','கலாத்தியர்','கலாத்தியர்கள்','கலேஷியன்ஸ்','kalathiyar','galathiyar'] },
  { id: 49, enName: 'Ephesians', enShort: 'Eph', taName: 'எபேசியர்', taShort: 'எபே', testament: 'NT', category: 'paul',
    chapterCounts: [23,22,21,32,33,24],
    aliases: ['eph','ep','ephesian','ephesians','எபே','எபேசியர்','எபேசியர்கள்','எஃபிசியன்ஸ்','எபிசியன்ஸ்','epesiyar','ebesiyar'] },
  { id: 50, enName: 'Philippians', enShort: 'Phil', taName: 'பிலிப்பியர்', taShort: 'பிலி', testament: 'NT', category: 'paul',
    chapterCounts: [30,30,21,23],
    aliases: ['phil','php','pp','philippian','philippians','phillipians','philipians','பிலி','பிலிப்பியர்','பிலிபியர்','பிலிப்பியர்கள்','பிலிப்பியன்ஸ்','pilippiyar','philippiyar'] },
  { id: 51, enName: 'Colossians', enShort: 'Col', taName: 'கொலோசெயர்', taShort: 'கொலோ', testament: 'NT', category: 'paul',
    chapterCounts: [29,23,25,18],
    aliases: ['col','co','colossian','colossians','colosians','கொலோ','கொலோசெயர்','கொலோசியர்','கொலொசியர்','கொலோஷியன்ஸ்','koloseyar'] },
  { id: 52, enName: '1 Thessalonians', enShort: '1 Thess', taName: '1 தெசலோனிக்கேயர்', taShort: '1 தெச', testament: 'NT', category: 'paul',
    chapterCounts: [10,20,13,18,28],
    aliases: ['1thess','1 thess','1th','1 thessalonians','1 thesalonian','1 thesalonians','first thessalonians','one thessalonians','1 தெச','1 தெசலோனிக்கேயர்','1 தெசலோனியர்','1 தெசலோனிக்கர்','1 தெசலோனியன்ஸ்','1 thesalonikkeyar'] },
  { id: 53, enName: '2 Thessalonians', enShort: '2 Thess', taName: '2 தெசலோனிக்கேயர்', taShort: '2 தெச', testament: 'NT', category: 'paul',
    chapterCounts: [12,17,18],
    aliases: ['2thess','2 thess','2th','2 thessalonians','2 thesalonian','2 thesalonians','second thessalonians','two thessalonians','2 தெச','2 தெசலோனிக்கேயர்','2 தெசலோனியர்','2 தெசலோனிக்கர்','2 தெசலோனியன்ஸ்','2 thesalonikkeyar'] },
  { id: 54, enName: '1 Timothy', enShort: '1 Tim', taName: '1 தீமோத்தேயு', taShort: '1 தீமோ', testament: 'NT', category: 'paul',
    chapterCounts: [20,15,16,16,25,21],
    aliases: ['1tim','1 tim','1ti','1 timothy','first timothy','one timothy','i timothy','1 தீமோ','1 தீமோத்தேயு','1 திமோத்தேயு','1 டிமோதி','1 thimotheyu','1 timothy'] },
  { id: 55, enName: '2 Timothy', enShort: '2 Tim', taName: '2 தீமோத்தேயு', taShort: '2 தீமோ', testament: 'NT', category: 'paul',
    chapterCounts: [18,26,17,22],
    aliases: ['2tim','2 tim','2ti','2 timothy','second timothy','two timothy','ii timothy','2 தீமோ','2 தீமோத்தேயு','2 திமோத்தேயு','2 டிமோதி','2 thimotheyu'] },
  { id: 56, enName: 'Titus', enShort: 'Titus', taName: 'தீத்து', taShort: 'தீத்', testament: 'NT', category: 'paul',
    chapterCounts: [16,15,15],
    aliases: ['titus','tit','ti','தீத்','தீத்து','டைட்டஸ்','theethu'] },
  { id: 57, enName: 'Philemon', enShort: 'Phlm', taName: 'பிலேமோன்', taShort: 'பிலே', testament: 'NT', category: 'paul',
    chapterCounts: [25],
    aliases: ['phlm','phm','pm','philemon','பிலே','பிலேமோன்','pilemon'] },
  { id: 58, enName: 'Hebrews', enShort: 'Heb', taName: 'எபிரெயர்', taShort: 'எபி', testament: 'NT', category: 'epistle',
    chapterCounts: [14,18,19,16,14,20,28,13,28,39,40,29,25],
    aliases: ['heb','he','hebrew','hebrews','hebrows','எபி','எபிரெயர்','எபிரியர்','எபிரேயர்','எபிரெயர்கள்','ஹீப்ரூஸ்','ஹீப்ரூ','ebireyar','ebreyar'] },
  { id: 59, enName: 'James', enShort: 'Jas', taName: 'யாக்கோபு', taShort: 'யாக்', testament: 'NT', category: 'epistle',
    chapterCounts: [27,26,18,17,20],
    aliases: ['jas','jm','james','jame','யாக்','யாக்கோபு','ஜேம்ஸ்','yakkobu','yakobu'] },
  { id: 60, enName: '1 Peter', enShort: '1 Pet', taName: '1 பேதுரு', taShort: '1 பேது', testament: 'NT', category: 'epistle',
    chapterCounts: [25,25,22,19,14],
    aliases: ['1pet','1 pet','1pe','1pt','1 peter','first peter','one peter','i peter','1 பேது','1 பேதுரு','1 பீட்டர்','1 pethuru','1 pedhuru'] },
  { id: 61, enName: '2 Peter', enShort: '2 Pet', taName: '2 பேதுரு', taShort: '2 பேது', testament: 'NT', category: 'epistle',
    chapterCounts: [21,22,18],
    aliases: ['2pet','2 pet','2pe','2pt','2 peter','second peter','two peter','ii peter','2 பேது','2 பேதுரு','2 பீட்டர்','2 pethuru','2 pedhuru'] },
  { id: 62, enName: '1 John', enShort: '1 John', taName: '1 யோவான்', taShort: '1 யோவா', testament: 'NT', category: 'epistle',
    chapterCounts: [10,29,24,21,21],
    aliases: ['1john','1 john','1jn','1jo','first john','one john','i john','1 யோவா','1 யோவான்','1 யோவன்','1 ஜான்','1 yovan','1 yohaan'] },
  { id: 63, enName: '2 John', enShort: '2 John', taName: '2 யோவான்', taShort: '2 யோவா', testament: 'NT', category: 'epistle',
    chapterCounts: [13],
    aliases: ['2john','2 john','2jn','2jo','second john','two john','ii john','2 யோவா','2 யோவான்','2 யோவன்','2 ஜான்','2 yovan','2 yohaan'] },
  { id: 64, enName: '3 John', enShort: '3 John', taName: '3 யோவான்', taShort: '3 யோவா', testament: 'NT', category: 'epistle',
    chapterCounts: [14],
    aliases: ['3john','3 john','3jn','3jo','third john','three john','iii john','3 யோவா','3 யோவான்','3 யோவன்','3 ஜான்','3 yovan','3 yohaan'] },
  { id: 65, enName: 'Jude', enShort: 'Jude', taName: 'யூதா', taShort: 'யூதா', testament: 'NT', category: 'epistle',
    chapterCounts: [25],
    aliases: ['jude','jud','jd','யூதா','ஜூட்','yutha','yoodha'] },
  { id: 66, enName: 'Revelation', enShort: 'Rev', taName: 'வெளிப்படுத்தின விசேஷம்', taShort: 'வெளி', testament: 'NT', category: 'epistle',
    chapterCounts: [20,29,22,11,14,17,17,13,21,11,19,17,18,20,8,21,18,24,21,15,27,21],
    aliases: ['rev','re','revelation','revelations','revalation','revlation','apocalypse','வெளி','வெளிப்படுத்தல்','வெளிப்படுத்துதல்','வெளிப்படுத்தின விசேஷம்','வெளிப்படுத்திய விசேஷம்','ரெவலேஷன்','ரெவலேசன்','velipaduthal','velipaduthina'] }
]

export function getBookById(id: number): BookInfo | undefined {
  return BIBLE_BOOKS.find((b) => b.id === id)
}

export function normalizeBibleLangCode(language?: string, fallback = 'en'): BookListLang {
  const s = (language || '').trim().toLowerCase()
  if (s.startsWith('ta') || s.includes('tamil')) return 'ta'
  if (s.startsWith('hi') || s.includes('hindi')) return 'hi'
  if (s.startsWith('en') || s.includes('english')) return 'en'
  const fb = fallback.toLowerCase()
  if (fb.startsWith('ta') || fb.includes('tamil')) return 'ta'
  if (fb.startsWith('hi') || fb.includes('hindi')) return 'hi'
  return 'en'
}

export function resolveBookListLang(bookLang?: BookListLang, fallback = 'en'): BookListLang {
  if (bookLang === 'en' || bookLang === 'ta' || bookLang === 'hi') return bookLang
  return normalizeBibleLangCode(fallback)
}

export function getAvailableBookLangs(
  bibles: Array<{ language?: string }>,
  current?: BookListLang
): BookListLang[] {
  const langs = new Set<BookListLang>(['en', 'ta'])
  for (const b of bibles) {
    const code = normalizeBibleLangCode(b.language)
    if (code === 'hi') langs.add('hi')
  }
  if (current) langs.add(current)
  return (['en', 'ta', 'hi'] as BookListLang[]).filter((l) => langs.has(l))
}

export function getBookDisplayName(id: number, language: string): string {
  const b = getBookById(id)
  if (!b) return `Book ${id}`
  const code = normalizeBibleLangCode(language)
  if (code === 'ta') return b.taName
  if (code === 'hi') return b.hiName || HINDI_BOOK_NAMES[b.id] || b.enName
  return b.enName
}

export const HINDI_BOOK_NAMES: Record<number, string> = {
  1: 'उत्पत्ति', 2: 'निर्गमन', 3: 'लैव्यव्यवस्था', 4: 'गिनती', 5: 'व्यवस्थाविवरण',
  6: 'यहोशू', 7: 'न्यायियों', 8: 'रूत', 9: '1 शमूएल', 10: '2 शमूएल',
  11: '1 राजाओं', 12: '2 राजाओं', 13: '1 इतिहास', 14: '2 इतिहास', 15: 'एज्रा',
  16: 'नहेम्याह', 17: 'एस्तेर', 18: 'अय्यूब', 19: 'भजन संहिता', 20: 'नीतिवचन',
  21: 'सभोपदेशक', 22: 'श्रेष्ठगीत', 23: 'यशायाह', 24: 'यिर्मयाह', 25: 'विलापगीत',
  26: 'यहेजकेल', 27: 'दानिय्येल', 28: 'होशे', 29: 'योएल', 30: 'आमोस',
  31: 'ओबद्याह', 32: 'योना', 33: 'मीका', 34: 'नहूम', 35: 'हबक्कूक',
  36: 'सपन्याह', 37: 'हाग्गै', 38: 'जकर्याह', 39: 'मलाकी', 40: 'मत्ती',
  41: 'मरकुस', 42: 'लूका', 43: 'यूहन्ना', 44: 'प्रेरितों के काम', 45: 'रोमियों',
  46: '1 कुरिन्थियों', 47: '2 कुरिन्थियों', 48: 'गलातियों', 49: 'इफिसियों', 50: 'फिलिप्पियों',
  51: 'कुलुस्सियों', 52: '1 थिस्सलुनीकियों', 53: '2 थिस्सलुनीकियों', 54: '1 तीमुथियुस', 55: '2 तीमुथियुस',
  56: 'तीतुस', 57: 'फिलेमोन', 58: 'इब्रानियों', 59: 'याकूब', 60: '1 पतरस',
  61: '2 पतरस', 62: '1 यूहन्ना', 63: '2 यूहन्ना', 64: '3 यूहन्ना', 65: 'यहूदा',
  66: 'प्रकाशितवाक्य'
}

export function isValidRef(book: number, chapter: number, verse: number, endVerse?: number): boolean {
  const b = getBookById(book)
  if (!b) return false
  if (chapter < 1 || chapter > b.chapterCounts.length) return false
  const maxV = b.chapterCounts[chapter - 1]
  if (verse < 1 || verse > maxV) return false
  if (endVerse !== undefined && (endVerse < verse || endVerse > maxV)) return false
  return true
}

export function formatRefLabel(
  book: number,
  chapter: number,
  verse: number,
  endVerse?: number,
  language = 'en',
  versionAcronym?: string
): string {
  const name = getBookDisplayName(book, language)
  const vPart = endVerse && endVerse > verse ? `${verse}-${endVerse}` : `${verse}`
  const base = `${name} ${chapter}:${vPart}`
  return versionAcronym ? `${base} (${versionAcronym})` : base
}

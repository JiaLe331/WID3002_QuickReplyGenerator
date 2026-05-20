"""
Build hand-crafted realistic holdout chats for evaluating fine-tuned model.

Outputs backend/data/holdout_realistic.jsonl with 100 multi-turn chats:
  - 60 English  (en)
  - 25 Chinese  (zh)
  - 15 Malay    (ms)

Each chat: 4-20 turns, alternating Person A / Person B.
Format matches training data: user = full context as 'Person X: ...' lines,
assistant = single next-turn gold reply.

Usage:
    python finetune/build_holdout.py
"""

import json
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = PROJECT_ROOT / "data" / "holdout_realistic.jsonl"

SYSTEM_PROMPT = (
    "You are a quick reply assistant. Given the conversation context, "
    "suggest 3 short, contextually appropriate replies. Format each reply "
    "on a new line as:\n1. [reply]\n2. [reply]\n3. [reply]\n"
    "Keep each reply under 20 words. Vary the intent across the 3 replies."
)


def make_chat(lang: str, turns: list[tuple[str, str]]) -> dict:
    """turns: list of (speaker, text). Last item is the gold next reply."""
    assert len(turns) >= 3, "need at least 3 turns (2 context + 1 gold)"
    context = turns[:-1]
    gold_speaker, gold_text = turns[-1]
    user_content = "\n".join(f"Person {s}: {t}" for s, t in context)
    assistant_content = f"Person {gold_speaker}: {gold_text}"
    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_content},
            {"role": "assistant", "content": assistant_content},
        ],
        "lang": lang,
    }


# ---------------------------------------------------------------------------
# English chats (60)
# ---------------------------------------------------------------------------
EN_CHATS: list[list[tuple[str, str]]] = [
    # --- friends: casual / lunch / weekend ---
    [("A", "yo u free for lunch tmr?"),
     ("B", "ya what time"),
     ("A", "1pm? was thinking that new ramen spot"),
     ("B", "the one in bangsar?"),
     ("A", "ya same one"),
     ("B", "down. meet there?")],

    [("A", "guess who i saw at the gym today"),
     ("B", "who"),
     ("A", "your ex lol"),
     ("B", "ugh stop"),
     ("A", "he was doing curls in the mirror"),
     ("B", "of course he was")],

    [("A", "movie tonight?"),
     ("B", "what's showing"),
     ("A", "dune part 3 finally"),
     ("B", "omg yes ive been waiting"),
     ("A", "9pm gsc?"),
     ("B", "book me a seat ill venmo u")],

    [("A", "u still coming this weekend?"),
     ("B", "ya saturday right"),
     ("A", "yeah, bring snacks"),
     ("B", "got chips and beer covered"),
     ("A", "perfect")],

    [("A", "i'm so hungover"),
     ("B", "told u not to do that last shot"),
     ("A", "i hate when ur right"),
     ("B", "go drink water and sleep more"),
     ("A", "k mom")],

    [("A", "did u finish the assignment?"),
     ("B", "barely. submitted 2 mins before deadline"),
     ("A", "lmaooo classic u"),
     ("B", "what about u"),
     ("A", "didnt even start")],

    [("A", "wanna grab boba?"),
     ("B", "yes pls. tealive?"),
     ("A", "the one near campus?"),
     ("B", "ya 4pm"),
     ("A", "ok save me a seat if u get there first")],

    [("A", "my cat just knocked over my coffee"),
     ("B", "rip laptop"),
     ("A", "no thank god, just the carpet"),
     ("B", "small wins"),
     ("A", "i'm starting to think she does it on purpose")],

    [("A", "u wanna join the bball game sunday?"),
     ("B", "where"),
     ("A", "ttdi court 4pm"),
     ("B", "im in. need anything?"),
     ("A", "just bring water")],

    [("A", "btw thanks for covering my shift"),
     ("B", "no worries u'd do the same"),
     ("A", "still, lemme get u dinner this week"),
     ("B", "deal")],

    # --- dating / relationship ---
    [("A", "miss u"),
     ("B", "miss u more"),
     ("A", "what time u finish work today"),
     ("B", "6ish. wanna grab dinner?"),
     ("A", "yes pls")],

    [("A", "are u mad at me"),
     ("B", "no why"),
     ("A", "u've been quiet all day"),
     ("B", "just tired babe sorry"),
     ("A", "ok as long as we're good"),
     ("B", "we are. promise")],

    [("A", "happy anniversary love ❤️"),
     ("B", "happy anniversary!! 2 years already wtf"),
     ("A", "best 2 years of my life"),
     ("B", "stoppppp i'm gonna cry at work"),
     ("A", "see u at dinner tonight?"),
     ("B", "can't wait")],

    [("A", "we need to talk"),
     ("B", "about what"),
     ("A", "what u said to my mom yesterday"),
     ("B", "ugh i knew this was coming"),
     ("A", "she was really hurt"),
     ("B", "ok lets talk tonight im sorry")],

    [("A", "wyd"),
     ("B", "just got out of class. u?"),
     ("A", "thinking about u"),
     ("B", "smooth"),
     ("A", "is it working?"),
     ("B", "maybe a little")],

    [("A", "dont forget dinner with my parents friday"),
     ("B", "i remember. 7pm right"),
     ("A", "ya. wear the blue shirt they like"),
     ("B", "lol got it")],

    [("A", "i can't do this anymore"),
     ("B", "what do u mean"),
     ("A", "us. its too much"),
     ("B", "can we talk in person pls"),
     ("A", "fine. tomorrow at the park")],

    [("A", "babe pick something for dinner pls"),
     ("B", "i picked yesterday"),
     ("A", "fine, pizza?"),
     ("B", "yesss"),
     ("A", "same place as usual?"),
     ("B", "ya the one with garlic crust")],

    # --- work / colleague ---
    [("A", "did u see the email from boss"),
     ("B", "the one about the deadline?"),
     ("A", "yeah he pushed it to friday"),
     ("B", "thank god. i was screwed otherwise"),
     ("A", "same lol")],

    [("A", "can u review my slides before the meeting"),
     ("B", "send em over. when's the meeting"),
     ("A", "3pm"),
     ("B", "k ill check by 2")],

    [("A", "im calling in sick today"),
     ("B", "u ok?"),
     ("A", "food poisoning i think"),
     ("B", "yikes feel better. ill cover ur standup"),
     ("A", "ty u're the best")],

    [("A", "boss wants the report by EOD"),
     ("B", "are u kidding me"),
     ("A", "wish i was"),
     ("B", "ok dividing it up. i'll do section 2 and 3"),
     ("A", "perfect. ill take 1 and 4")],

    [("A", "did the deploy go through?"),
     ("B", "ya but theres a bug in checkout"),
     ("A", "what kind of bug"),
     ("B", "tax calc is off by 1 cent on certain items"),
     ("A", "lol classic. rollback or hotfix?"),
     ("B", "hotfix. small enough")],

    [("A", "u going to the team lunch?"),
     ("B", "ya is alex coming"),
     ("A", "i think so why"),
     ("B", "ok nvm ill come"),
     ("A", "lmao what happened between u two")],

    [("A", "i got the promotion!!!"),
     ("B", "DUDE congrats"),
     ("A", "i can't believe it"),
     ("B", "u deserve it. drinks on u tonight"),
     ("A", "haha deal")],

    [("A", "client just rejected the design"),
     ("B", "are u serious"),
     ("A", "third round of revisions"),
     ("B", "what do they want now"),
     ("A", "they want it 'more modern but also classic'"),
     ("B", "i hate this")],

    [("A", "can we move the 1:1 to friday"),
     ("B", "sure works for me"),
     ("A", "same time?"),
     ("B", "ya 11am")],

    [("A", "yo the printer is broken again"),
     ("B", "of course it is"),
     ("A", "i have a meeting in 10 min"),
     ("B", "try the one on the 4th floor"),
     ("A", "thx running")],

    # --- family ---
    [("A", "mom can u pick me up from school"),
     ("B", "what time"),
     ("A", "330"),
     ("B", "ok ill be there. front gate"),
     ("A", "ty")],

    [("A", "did u eat already"),
     ("B", "not yet, just got home"),
     ("A", "i left some rice in the fridge"),
     ("B", "ok ty ma")],

    [("A", "ur dad is driving me crazy"),
     ("B", "what happened now"),
     ("A", "he won't stop watching that war documentary"),
     ("B", "just put on netflix in the bedroom"),
     ("A", "good idea")],

    [("A", "auntie is coming this weekend"),
     ("B", "the one from penang?"),
     ("A", "yes. dont mention her divorce"),
     ("B", "lol got it. for how long"),
     ("A", "3 nights")],

    [("A", "can u help me with my homework"),
     ("B", "which subject"),
     ("A", "maths. word problems"),
     ("B", "ok bring it to the living room ill help after dinner")],

    [("A", "happy birthday lil bro"),
     ("B", "thankssss"),
     ("A", "you're officially old now"),
     ("B", "im 22 wtf"),
     ("A", "exactly. ancient")],

    [("A", "where r u i told u 7pm"),
     ("B", "stuck in traffic sorry"),
     ("A", "u always do this"),
     ("B", "i know im sorry. 15 min away"),
     ("A", "fine. drive safe")],

    [("A", "grocery list: milk, eggs, bread, bananas"),
     ("B", "anything else"),
     ("A", "oh and toilet paper"),
     ("B", "k. lemme know if u remember more")],

    [("A", "the dog ate my homework"),
     ("B", "thats not gonna fly with ur teacher"),
     ("A", "no seriously, max ate my notebook"),
     ("B", "omg send a pic to the teacher then")],

    [("A", "dad fell asleep on the couch again"),
     ("B", "with the tv on?"),
     ("A", "of course"),
     ("B", "just leave him be lol")],

    # --- customer service / delivery ---
    [("A", "hi, my food still hasn't arrived"),
     ("B", "im sorry to hear that. can i get your order number"),
     ("A", "#A4892"),
     ("B", "checking now... the driver had a flat tire. its been reassigned"),
     ("A", "how long now"),
     ("B", "around 20 more minutes. we'll add a $5 credit for the trouble")],

    [("A", "i need to return this shirt"),
     ("B", "sure, do u have the receipt"),
     ("A", "no but i paid with my card"),
     ("B", "no problem, can i see the card and the item"),
     ("A", "here u go")],

    [("A", "is the gym open tomorrow"),
     ("B", "yes 6am to 11pm"),
     ("A", "even on the public holiday?"),
     ("B", "holiday hours are 8am to 8pm"),
     ("A", "ok thanks")],

    [("A", "my flight got cancelled"),
     ("B", "oh no which one"),
     ("A", "MH128 to singapore"),
     ("B", "checking... we can rebook u on the 9pm flight no fee"),
     ("A", "anything earlier?"),
     ("B", "next available before that is fully booked. 9pm is the earliest")],

    [("A", "my account got locked out"),
     ("B", "let me help. can i verify your registered email"),
     ("A", "john.doe@gmail.com"),
     ("B", "thanks. ill send a reset link now. it should arrive in 2 min")],

    [("A", "hi looking for the cardiologist"),
     ("B", "dr. lim? hes on level 3, clinic 12"),
     ("A", "thanks. do i need to register first?"),
     ("B", "yes at the counter on the same floor")],

    # --- group / planning ---
    [("A", "guys what time we meeting at the airport"),
     ("B", "flight is 9am so... 6am?"),
     ("C", "thats too early. 630 should be fine"),
     ("A", "checkin closes 45 min before, lets do 615"),
     ("B", "fine. uber or grab?"),
     ("C", "ill drive. ill pick u both up at 530")],

    [("A", "birthday plans tonight?"),
     ("B", "thought we're doing the rooftop bar"),
     ("C", "the rooftop is fully booked"),
     ("A", "wait what"),
     ("C", "i tried. they said next slot is 11pm"),
     ("B", "ugh. plan b?"),
     ("A", "house party at mine?")],

    [("A", "trip to bali — whos in"),
     ("B", "im in"),
     ("C", "depends on dates. when"),
     ("A", "june 15-22"),
     ("C", "i have a wedding june 18 :("),
     ("B", "can we shift it to the week after?"),
     ("A", "lemme check flights")],

    [("A", "secret santa budget?"),
     ("B", "50?"),
     ("C", "thats steep. 30?"),
     ("A", "30 sounds fair"),
     ("B", "ok 30 it is. when do we draw"),
     ("A", "this friday at the office")],

    [("A", "potluck saturday — what r u bringing"),
     ("B", "pasta salad probably"),
     ("C", "ill do the dessert"),
     ("A", "perfect. ive got mains covered")],

    [("A", "study group sunday?"),
     ("B", "ya which library"),
     ("C", "the one near central. it has power outlets"),
     ("A", "10am to 4pm?"),
     ("B", "make it 11. i sleep in on sundays")],

    # --- misc (neighbor / landlord / roommate / service) ---
    [("A", "hey, ur dog was barking all night"),
     ("B", "omg im so sorry"),
     ("A", "everything ok?"),
     ("B", "she had a stomach issue. taking her to the vet today"),
     ("A", "hope she gets better")],

    [("A", "rent is due tomorrow just a reminder"),
     ("B", "got it. transferring now"),
     ("A", "ty"),
     ("B", "same account as last month?"),
     ("A", "yes")],

    [("A", "the bathroom sink is clogged again"),
     ("B", "ill call the plumber tomorrow morning"),
     ("A", "can u use the hair drain thing too"),
     ("B", "i bought one last week ill try tonight")],

    [("A", "hi i have an appointment at 3"),
     ("B", "name?"),
     ("A", "sarah lim, haircut"),
     ("B", "yes please take a seat, jenny will be with u in 5")],

    [("A", "my tooth has been hurting for 2 days"),
     ("B", "which side"),
     ("A", "lower right molar"),
     ("B", "ok ill take a look. lets get an xray first"),
     ("A", "is it gonna hurt"),
     ("B", "no, the xray is painless. promise")],

    [("A", "ur car is blocking mine"),
     ("B", "omg sorry im coming down now"),
     ("A", "tysm im running late"),
     ("B", "1 min")],

    [("A", "package was left in the rain"),
     ("B", "oh no. is the item damaged"),
     ("A", "the box is soaked but havent opened yet"),
     ("B", "pls open and lmk. ill arrange a replacement if needed")],

    [("A", "did u finish using the washing machine"),
     ("B", "yeah just took mine out, its all urs"),
     ("A", "thx"),
     ("B", "btw the dryer is acting weird again")],

    [("A", "ur uber here yet"),
     ("B", "2 min away"),
     ("A", "ok ill come down"),
     ("B", "white toyota plate VBX"),
     ("A", "got it")],

    [("A", "i locked myself out again"),
     ("B", "are u serious"),
     ("A", "the spare is still at ur place right"),
     ("B", "yeah come grab it im home"),
     ("A", "you're a lifesaver")],
]


# ---------------------------------------------------------------------------
# Chinese chats (25)
# ---------------------------------------------------------------------------
ZH_CHATS: list[list[tuple[str, str]]] = [
    # --- 朋友闲聊 ---
    [("A", "晚上吃啥"),
     ("B", "随便 你定"),
     ("A", "火锅?"),
     ("B", "可以啊 海底捞还是小肥羊"),
     ("A", "海底捞吧 上次小肥羊太咸了"),
     ("B", "ok 我七点到")],

    [("A", "你看了昨晚那集没"),
     ("B", "看了 太离谱了"),
     ("A", "我没想到他真的会死"),
     ("B", "下周肯定有反转"),
     ("A", "希望吧 不然我弃剧")],

    [("A", "周末去爬山?"),
     ("B", "哪座"),
     ("A", "云顶"),
     ("B", "走路上去吗 那要走多久"),
     ("A", "三小时左右"),
     ("B", "...坐缆车不行吗"),
     ("A", "懒鬼")],

    [("A", "我刚被老板骂了"),
     ("B", "怎么了"),
     ("A", "PPT写错了一个数字"),
     ("B", "他至于吗"),
     ("A", "他就那样 我习惯了"),
     ("B", "晚上喝一杯?"),
     ("A", "必须的")],

    [("A", "新店开张了 要不要去"),
     ("B", "哪家"),
     ("A", "就是那家网红咖啡"),
     ("B", "排队多吗"),
     ("A", "下午应该还好"),
     ("B", "走")],

    [("A", "我跟你说 我中彩票了"),
     ("B", "多少"),
     ("A", "30块"),
     ("B", "...你认真的吗"),
     ("A", "也是钱啊"),
     ("B", "好好好 请我喝奶茶")],

    [("A", "你猫还在你家吗"),
     ("B", "在啊 怎么了"),
     ("A", "我下班可以来撸吗"),
     ("B", "随时 它最近特别粘人"),
     ("A", "好哒")],

    # --- 情侣 ---
    [("A", "今天好累"),
     ("B", "怎么了宝"),
     ("A", "加班到现在"),
     ("B", "我等你回来 给你按摩好不好"),
     ("A", "你最好了")],

    [("A", "你又忘记倒垃圾了"),
     ("B", "诶 我马上去"),
     ("A", "都说了几次了"),
     ("B", "知道错了下次一定"),
     ("A", "每次都这么说")],

    [("A", "情人节想吃什么"),
     ("B", "你定就好"),
     ("A", "每次都让我定 累"),
     ("B", "好啦那西餐 上次那家"),
     ("A", "可以 我订位")],

    [("A", "你在哪"),
     ("B", "刚下班 你呢"),
     ("A", "在你家楼下"),
     ("B", "你怎么不说一声"),
     ("A", "想给你惊喜"),
     ("B", "我马上回 等我十分钟")],

    [("A", "周末回我家吃饭好不好"),
     ("B", "你妈不会又问什么时候结婚吧"),
     ("A", "我提前跟她说"),
     ("B", "好吧 那我去")],

    [("A", "我们是不是好久没看电影了"),
     ("B", "确实"),
     ("A", "今晚?"),
     ("B", "看什么"),
     ("A", "随便都行 反正我看你"),
     ("B", "油腻")],

    # --- 工作同事 ---
    [("A", "明天的会改到下午了"),
     ("B", "几点"),
     ("A", "三点 会议室B"),
     ("B", "收到 PPT你做完了吗"),
     ("A", "还差最后一页")],

    [("A", "客户又改需求了"),
     ("B", "改什么"),
     ("A", "整个首页重做"),
     ("B", "卧槽 又来"),
     ("A", "工期不变"),
     ("B", "他们真当我们是机器")],

    [("A", "你帮我看下这段代码"),
     ("B", "哪里有问题"),
     ("A", "循环里报错 我看不出来"),
     ("B", "发我看看"),
     ("A", "发了")],

    [("A", "今晚加班吗"),
     ("B", "应该要 你呢"),
     ("A", "我也是 一起叫外卖?"),
     ("B", "好 就上次那家"),
     ("A", "我下单")],

    [("A", "下周年假批了"),
     ("B", "几天"),
     ("A", "五天 去日本"),
     ("B", "羡慕 帮我带白色恋人"),
     ("A", "没问题")],

    # --- 家人 ---
    [("A", "妈 我今晚不回来吃了"),
     ("B", "怎么又不回来"),
     ("A", "公司聚餐"),
     ("B", "知道了 早点回来"),
     ("A", "嗯")],

    [("A", "爸 你药吃了没"),
     ("B", "忘了 等下吃"),
     ("A", "现在就去 不要拖"),
     ("B", "好好 知道了")],

    [("A", "姐 借我五百"),
     ("B", "又借 上次的呢"),
     ("A", "下个月发工资还你"),
     ("B", "你每次都这么说"),
     ("A", "这次真的真的")],

    [("A", "爷爷身体怎么样"),
     ("B", "好多了 上周复查医生说没事"),
     ("A", "那就好 我周末回去看他"),
     ("B", "他肯定开心")],

    # --- 客服 / 外卖 ---
    [("A", "你好 我的外卖还没到"),
     ("B", "请提供订单号"),
     ("A", "12873"),
     ("B", "查到了 骑手在路上 还有十分钟"),
     ("A", "好的谢谢")],

    [("A", "我想退货"),
     ("B", "请问什么原因"),
     ("A", "尺码不对"),
     ("B", "可以的 七天无理由退换"),
     ("A", "怎么寄回")],

    [("A", "网络又断了"),
     ("B", "您好 请问您的账号"),
     ("A", "139xxxx8888"),
     ("B", "查到了 您附近有线路故障 预计两小时内恢复"),
     ("A", "好快点啊 我在远程开会")],
]


# ---------------------------------------------------------------------------
# Malay chats (15)
# ---------------------------------------------------------------------------
MS_CHATS: list[list[tuple[str, str]]] = [
    # --- kawan ---
    [("A", "jom makan tengahari"),
     ("B", "kat mana"),
     ("A", "nasi kandar line clear"),
     ("B", "ok jumpa kat sana 1pm"),
     ("A", "sip")],

    [("A", "kau dah tengok cerita baru tu?"),
     ("B", "yang mana"),
     ("A", "yang kat netflix"),
     ("B", "belum lagi best tak"),
     ("A", "best gila kau kena tengok")],

    [("A", "esok kelas tak"),
     ("B", "ada pukul 10"),
     ("A", "alamak aku terlupa ada assignment"),
     ("B", "due bila"),
     ("A", "esok jugak"),
     ("B", "selamat berjaga")],

    [("A", "weekend ni free?"),
     ("B", "free aku. ada plan?"),
     ("A", "futsal jom"),
     ("B", "berapa orang"),
     ("A", "10 orang dah confirm"),
     ("B", "ok aku join")],

    # --- keluarga ---
    [("A", "mak abang dah balik?"),
     ("B", "belum lagi sayang"),
     ("A", "kenapa lambat sangat"),
     ("B", "jam teruk hari ni"),
     ("A", "ok suruh abang call bila dia balik")],

    [("A", "adik mana"),
     ("B", "tido kot"),
     ("A", "pukul 3 petang tido?"),
     ("B", "dia balik lewat semalam")],

    [("A", "mama masak apa hari ni"),
     ("B", "ayam masak kicap"),
     ("A", "yesss favorite aku"),
     ("B", "balik cepat sebelum sejuk")],

    # --- kerja ---
    [("A", "boss panggil tadi"),
     ("B", "pasal apa"),
     ("A", "report semalam tu"),
     ("B", "ada masalah?"),
     ("A", "dia kata kena ubah sikit"),
     ("B", "ok takpa boleh handle")],

    [("A", "kau ada meeting ke pukul 3?"),
     ("B", "ada. zoom"),
     ("A", "boss nak ko present?"),
     ("B", "ya. doakan aku")],

    [("A", "claim untuk overtime dah submit?"),
     ("B", "belum lagi"),
     ("A", "esok tarikh tutup tau"),
     ("B", "alamak. malam ni aku buat")],

    # --- couple ---
    [("A", "sayang dah makan?"),
     ("B", "belum lagi"),
     ("A", "kenapa belum makan?"),
     ("B", "tunggu awak la"),
     ("A", "ok i belikan sushi okay"),
     ("B", "best best")],

    [("A", "kenapa awak lama sangat reply"),
     ("B", "sorry tadi meeting"),
     ("A", "hmm"),
     ("B", "jangan marah la. nanti i tebus")],

    # --- service ---
    [("A", "hi nak tanya status order saya"),
     ("B", "boleh bagi nombor order?"),
     ("A", "MY28741"),
     ("B", "ok sekejap... order dah sampai warehouse, esok dihantar"),
     ("A", "terima kasih")],

    [("A", "grab driver tak sampai lagi"),
     ("B", "boleh bagi nombor booking"),
     ("A", "B5532"),
     ("B", "ya driver tersesat. dia akan call awak sekarang"),
     ("A", "ok")],

    [("A", "salam doktor"),
     ("B", "waalaikumsalam, apa simptom?"),
     ("A", "demam dah 3 hari, batuk sekali"),
     ("B", "ada sesak nafas?"),
     ("A", "tak ada. cuma rasa lemah"),
     ("B", "ok bagi saya periksa dulu")],
]


# ---------------------------------------------------------------------------
# Emit
# ---------------------------------------------------------------------------


def main() -> None:
    all_chats = []
    for c in EN_CHATS:
        all_chats.append(make_chat("en", c))
    for c in ZH_CHATS:
        all_chats.append(make_chat("zh", c))
    for c in MS_CHATS:
        all_chats.append(make_chat("ms", c))

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        for chat in all_chats:
            f.write(json.dumps(chat, ensure_ascii=False) + "\n")

    counts = {"en": len(EN_CHATS), "zh": len(ZH_CHATS), "ms": len(MS_CHATS)}
    total = sum(counts.values())
    print(f"Wrote {total} chats to {OUT_PATH}")
    print(f"  en: {counts['en']}")
    print(f"  zh: {counts['zh']}")
    print(f"  ms: {counts['ms']}")
    assert total == 100, f"expected 100 chats, got {total}"
    assert counts == {"en": 60, "zh": 25, "ms": 15}


if __name__ == "__main__":
    main()

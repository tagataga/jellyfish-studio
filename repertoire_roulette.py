# -*- coding: utf-8 -*-
"""
正经钢琴家点歌台 · 钢琴独奏 IMSLP 抽签引擎

核心策略：
1. 绝不靠大模型编造 IMSLP 链接：内置高品味钢琴独奏精选库（均附精确 IMSLP 词条）
   + IMSLP 官方 MediaWiki API 实时检索（锁死 Category:For piano 独奏分类，自动排除协奏曲/四手联弹/双钢琴）。
2. 支持中/英/日模糊作曲家名与流派/风格词（印象派、巴洛克、俄派、安可小品、夜曲等）。
3. 默认优先 2~8 分钟适合现场/安可的独奏单曲或单乐章，可手动放开大型作品（奏鸣曲/叙事曲/组曲）。
"""

from __future__ import annotations

import json
import random
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

IMSLP_API = "https://imslp.org/api.php"
IMSLP_WIKI_BASE = "https://imslp.org/wiki/"
UA = "FP30X-Piano-Studio/1.0 (+local)"

# 作曲家中/英/日别名 -> IMSLP 精确分类名（Category:... 后半段）
COMPOSER_ALIASES: dict[str, list[str]] = {
    "Ravel, Maurice": ["拉威尔", "ravel", "ラヴェル", "maurice ravel"],
    "Debussy, Claude": ["德彪西", "debussy", "ドビュッシー", "claude debussy"],
    "Chopin, Frédéric": ["肖邦", "蕭邦", "chopin", "ショパン", "frederic chopin"],
    "Liszt, Franz": ["李斯特", "liszt", "リスト", "franz liszt"],
    "Bach, Johann Sebastian": ["巴赫", "bach", "バッハ", "js bach", "johann sebastian bach"],
    "Scarlatti, Domenico": ["斯卡拉蒂", "scarlatti", "スカルラッティ", "domenico scarlatti"],
    "Mozart, Wolfgang Amadeus": ["莫扎特", "mozart", "モーツァルト"],
    "Beethoven, Ludwig van": ["贝多芬", "beethoven", "ベートーヴェン"],
    "Schubert, Franz": ["舒伯特", "schubert", "シューベルト"],
    "Schumann, Robert": ["舒曼", "schumann", "シューマン"],
    "Brahms, Johannes": ["勃拉姆斯", "布拉姆斯", "brahms", "ブラームス"],
    "Mendelssohn, Felix": ["门德尔松", "mendelssohn", "メンデルスゾーン"],
    "Rachmaninoff, Sergei": ["拉赫玛尼诺夫", "拉赫", "rachmaninoff", "rachmaninov", "ラフマニノフ"],
    "Scriabin, Aleksandr": ["斯克里亚宾", "斯克里亞賓", "scriabin", "skryabin", "スクリャービン"],
    "Medtner, Nikolay": ["梅特纳", "梅特納", "medtner", "メトネル"],
    "Prokofiev, Sergey": ["普罗科菲耶夫", "普罗", "prokofiev", "プロコフィエフ"],
    "Tchaikovsky, Pyotr": ["柴可夫斯基", "老柴", "tchaikovsky", "チャイコフスキー"],
    "Fauré, Gabriel": ["福雷", "佛瑞", "faure", "fauré", "フォーレ"],
    "Satie, Erik": ["萨蒂", "薩蒂", "satie", "サティ"],
    "Poulenc, Francis": ["普朗克", "poulenc", "プーランク"],
    "Granados, Enrique": ["格拉纳多斯", "granados", "グラナドス"],
    "Albéniz, Isaac": ["阿尔贝尼兹", "albeniz", "albéniz", "アルベニス"],
    "Mompou, Federico": ["蒙波", "mompou", "モンポウ"],
    "Grieg, Edvard": ["格里格", "grieg", "グリーグ"],
    "Rameau, Jean-Philippe": ["拉莫", "rameau", "ラモー"],
    "Couperin, François": ["库普兰", "couperin", "クープラン"],
    "Haydn, Joseph": ["海顿", "haydn", "ハイドン"],
    "Saint-Saëns, Camille": ["圣桑", "saint-saens", "saint-saëns", "サン＝サーンス"],
    "Alkan, Charles-Valentin": ["阿尔坎", "alkan", "アルカン"],
    "Chaminade, Cécile": ["沙米纳德", "chaminade", "シャミナード"],
    "Bortkiewicz, Sergei": ["博尔特凯维奇", "bortkiewicz", "ボルトキエヴィチ"],
    "Lyadov, Anatoly": ["利亚多夫", "lyadov", "liadov", "リャードフ"],
    "Janáček, Leoš": ["雅纳切克", "janacek", "janáček", "ヤナーチェク"],
    "Clementi, Muzio": ["克莱门蒂", "clementi", "クレメンティ"],
    "Field, John": ["菲尔德", "field", "フィールド"],
}

COMPOSER_ZH_MAP: dict[str, str] = {
    "Ravel, Maurice": "拉威尔 (Maurice Ravel)",
    "Debussy, Claude": "德彪西 (Claude Debussy)",
    "Chopin, Frédéric": "肖邦 (Frédéric Chopin)",
    "Liszt, Franz": "李斯特 (Franz Liszt)",
    "Bach, Johann Sebastian": "巴赫 (J. S. Bach)",
    "Scarlatti, Domenico": "斯卡拉蒂 (Domenico Scarlatti)",
    "Mozart, Wolfgang Amadeus": "莫扎特 (W. A. Mozart)",
    "Beethoven, Ludwig van": "贝多芬 (Ludwig van Beethoven)",
    "Schubert, Franz": "舒伯特 (Franz Schubert)",
    "Schumann, Robert": "舒曼 (Robert Schumann)",
    "Brahms, Johannes": "勃拉姆斯 (Johannes Brahms)",
    "Mendelssohn, Felix": "门德尔松 (Felix Mendelssohn)",
    "Rachmaninoff, Sergei": "拉赫玛尼诺夫 (Sergei Rachmaninoff)",
    "Scriabin, Aleksandr": "斯克里亚宾 (Alexander Scriabin)",
    "Medtner, Nikolay": "梅特纳 (Nikolai Medtner)",
    "Prokofiev, Sergey": "普罗科菲耶夫 (Sergei Prokofiev)",
    "Tchaikovsky, Pyotr": "柴可夫斯基 (P. I. Tchaikovsky)",
    "Fauré, Gabriel": "福雷 (Gabriel Fauré)",
    "Satie, Erik": "萨蒂 (Erik Satie)",
    "Poulenc, Francis": "普朗克 (Francis Poulenc)",
    "Granados, Enrique": "格拉纳多斯 (Enrique Granados)",
    "Albéniz, Isaac": "阿尔贝尼兹 (Isaac Albéniz)",
    "Mompou, Federico": "蒙波 (Federico Mompou)",
    "Grieg, Edvard": "格里格 (Edvard Grieg)",
    "Rameau, Jean-Philippe": "拉莫 (Jean-Philippe Rameau)",
    "Couperin, François": "库普兰 (François Couperin)",
    "Haydn, Joseph": "海顿 (Joseph Haydn)",
    "Saint-Saëns, Camille": "圣桑 (Camille Saint-Saëns)",
    "Alkan, Charles-Valentin": "阿尔坎 (Charles-Valentin Alkan)",
    "Chaminade, Cécile": "沙米纳德 (Cécile Chaminade)",
    "Bortkiewicz, Sergei": "博尔特凯维奇 (Sergei Bortkiewicz)",
    "Lyadov, Anatoly": "利亚多夫 (Anatoly Lyadov)",
    "Janáček, Leoš": "雅纳切克 (Leoš Janáček)",
}

# 风格 / 时期模糊词映射
STYLE_KEYWORDS: dict[str, list[str]] = {
    "印象派": ["印象派", "impressionist", "法国", "法派", "水景", "印象", "フランス"],
    "巴洛克": ["巴洛克", "baroque", "复调", "古键琴", "バロック"],
    "古典": ["古典", "古典主义", "古典派", "classical", "维也纳", "古典派"],
    "浪漫": ["浪漫", "浪漫派", "romantic", "抒情", "ロマン"],
    "俄派": ["俄派", "俄罗斯", "俄国", "russian", "斯拉夫", "ロシア"],
    "西班牙": ["西班牙", "拉丁", "spanish", "伊比利亚", "スペイン"],
    "北欧": ["北欧", "挪威", "nordic"],
    "安可小品": ["安可", "小品", "encore", "短小", "解闷", "精致", "アンコール"],
    "夜曲": ["夜曲", "nocturne", "夜晚", "静谧", "治愈", "温柔", "ノクターン"],
    "炫技": ["炫技", "辉煌", "高难", "技巧", "virtuoso", "练习曲", "etude"],
    "忧郁": ["忧郁", "悲伤", "深情", "秋日", "挽歌", "内省"],
    "舞曲": ["圆舞曲", "舞曲", "waltz", "玛祖卡", "小步舞曲", "华尔兹"],
}


def imslp_wiki_url(page_title: str) -> str:
    slug = page_title.replace(" ", "_")
    return IMSLP_WIKI_BASE + urllib.parse.quote(slug, safe="/:(),'")


# 精选「正经钢琴家点歌库」：全部为纯钢琴独奏（经核实 IMSLP 精确词条）
CURATED_REPERTOIRE: list[dict[str, Any]] = [
    # --- 拉威尔 ---
    {
        "uid": "ravel-jeux-deau",
        "composer_cat": "Ravel, Maurice",
        "title_orig": "Jeux d'eau, M.30",
        "title_zh": "水之嬉戏",
        "imslp_page": "Jeux d'eau, M.30 (Ravel, Maurice)",
        "duration_min": 5.5,
        "duration_label": "约 5–6 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "水景", "炫技", "安可小品"],
        "intro": "拉威尔 26 岁写就的印象派钢琴里程碑，灵感取自亨利·德·雷尼埃诗句“河神在搔他痒的水流中微笑”。全曲以晶莹的分解和弦与泛音色彩模拟喷泉、溪流与水花飞溅，极其考验钢琴家对高音区透明触键与踏板层次的掌控。",
    },
    {
        "uid": "ravel-pavane",
        "composer_cat": "Ravel, Maurice",
        "title_orig": "Pavane pour une infante défunte, M.19",
        "title_zh": "悼念公主的帕凡舞曲",
        "imslp_page": "Pavane pour une infante défunte, M.19 (Ravel, Maurice)",
        "duration_min": 6.0,
        "duration_label": "约 6 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "忧郁", "舞曲", "夜曲", "安可小品"],
        "intro": "并非悼念某位具体人物，而是拉威尔对西班牙宫廷古典仪态的一场怀旧白日梦。速度克制而高贵，表面看似简单，实则极度考验钢琴家对长线条歌唱性与内声部呼吸的拿捏。",
    },
    {
        "uid": "ravel-menuet-haydn",
        "composer_cat": "Ravel, Maurice",
        "title_orig": "Menuet sur le nom d'Haydn, M.58",
        "title_zh": "海顿之名小步舞曲",
        "imslp_page": "Menuet sur le nom d'Haydn, M.58 (Ravel, Maurice)",
        "duration_min": 2.0,
        "duration_label": "约 2 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "安可小品", "舞曲", "懂行冷门"],
        "intro": "为纪念海顿逝世百年而作的精巧密码小品，将 H-A-Y-D-N 五个字母转译为 B-A-D-D-G 动机并藏进倒影与逆行对位里。短小雅致、趣味盎然，点给专业钢琴家绝对会被夸懂行。",
    },
    {
        "uid": "ravel-borodine",
        "composer_cat": "Ravel, Maurice",
        "title_orig": "À la manière de Borodine, M.63/1",
        "title_zh": "仿鲍罗丁风格圆舞曲",
        "imslp_page": "À la manière de Borodine, M.63/1 (Ravel, Maurice)",
        "duration_min": 2.0,
        "duration_label": "约 2 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "舞曲", "安可小品", "懂行冷门"],
        "intro": "拉威尔极具幽默感的风格戏仿小品，用俄式抒情旋律裹着法国沙龙圆舞曲的微醺和声，2 分钟不到却精致得像一颗高级夹心巧克力，是绝佳的冷门安可曲。",
    },
    {
        "uid": "ravel-sonatine",
        "composer_cat": "Ravel, Maurice",
        "title_orig": "Sonatine, M.40",
        "title_zh": "小奏鸣曲（可单点第一乐章或全曲）",
        "imslp_page": "Sonatine, M.40 (Ravel, Maurice)",
        "duration_min": 11.0,
        "duration_label": "全曲约 11 分钟（单乐章 3–4 分钟）",
        "is_large_work": True,
        "era": "印象派",
        "tags": ["印象派", "法国", "古典", "精致"],
        "intro": "拉威尔把古典奏鸣曲骨架与印象派细密织体融为一体的典范之作。第一乐章清澈灵动、第二乐章典雅小步舞曲、终乐章则如托卡塔般闪烁流淌，结构紧凑毫无冗余。",
    },
    {
        "uid": "ravel-miroirs",
        "composer_cat": "Ravel, Maurice",
        "title_orig": "Miroirs, M.43 (如 No.3 Une barque sur l'océan / No.4 Alborada del gracioso)",
        "title_zh": "镜（组曲，可单点《海上孤舟》或《小丑的晨歌》）",
        "imslp_page": "Miroirs, M.43 (Ravel, Maurice)",
        "duration_min": 14.0,
        "duration_label": "单曲约 5–7 分钟 / 全套约 28 分钟",
        "is_large_work": True,
        "era": "印象派",
        "tags": ["印象派", "法国", "炫技", "水景", "西班牙"],
        "intro": "拉威尔最具先锋色彩的五首音画组曲，其中《海上孤舟》的浪涛琶音与《小丑的晨歌》的同音轮指吉他效果，都是试金石级别的音乐会名段。",
    },
    # --- 德彪西 ---
    {
        "uid": "debussy-images-1",
        "composer_cat": "Debussy, Claude",
        "title_orig": "Images, Livre I, L.110 (No.1 Reflets dans l'eau)",
        "title_zh": "意象集第一册（推荐第 1 首《水中倒影》）",
        "imslp_page": "Images, L.110 (Debussy, Claude)",
        "duration_min": 5.5,
        "duration_label": "单曲约 5–6 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "水景", "夜曲", "安可小品"],
        "intro": "《水中倒影》以三个下行的水滴音展开，随后化作光影斑驳的涟漪与涌浪，最后归于近乎听不见的寂静。比《月光》更考验音色想象力，钢琴家通常非常爱弹。",
    },
    {
        "uid": "debussy-isle-joyeuse",
        "composer_cat": "Debussy, Claude",
        "title_orig": "L'isle joyeuse, L.106",
        "title_zh": "欢乐岛",
        "imslp_page": "L'isle joyeuse, L.106 (Debussy, Claude)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "炫技", "辉煌"],
        "intro": "灵感来自华托名画《发舟西苔岛》，全曲洋溢着地中海阳光般的绚烂狂喜。开篇华彩颤音与结尾交响乐般的辉煌高潮，是德彪西最热烈的一首独奏炫技杰作。",
    },
    {
        "uid": "debussy-arabesque-1",
        "composer_cat": "Debussy, Claude",
        "title_orig": "2 Arabesques, L.66 (No.1 in E major)",
        "title_zh": "第一阿拉伯风格曲",
        "imslp_page": "2 Arabesques, L.66 (Debussy, Claude)",
        "duration_min": 4.5,
        "duration_label": "约 4–5 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "安可小品", "夜曲"],
        "intro": "如植物藤蔓般优雅缠绕的三连音线条，带着青年德彪西特有的清甜气息。二对三的微妙律动若由高手弹出，会呈现丝绸般的流动质感。",
    },
    {
        "uid": "debussy-preludes-1",
        "composer_cat": "Debussy, Claude",
        "title_orig": "Préludes, Livre I, L.117 (推荐《亚麻色头发的少女》或《沉没的教堂》)",
        "title_zh": "前奏曲第一册（任选单首）",
        "imslp_page": "Préludes, Livre 1, L.117 (Debussy, Claude)",
        "duration_min": 4.0,
        "duration_label": "单首约 2.5–6 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["印象派", "法国", "安可小品", "夜曲", "前奏曲"],
        "intro": "德彪西把标题藏在乐谱末尾，让听众先沉浸在画面里：《亚麻色头发的少女》温润如诗，《沉没的教堂》则用深沉钟声在钢琴上造出整座海底大教堂的共鸣。",
    },
    # --- 肖邦 ---
    {
        "uid": "chopin-nocturne-27-2",
        "composer_cat": "Chopin, Frédéric",
        "title_orig": "Nocturne in D-flat major, Op.27 No.2",
        "title_zh": "降 D 大调夜曲 Op.27 No.2",
        "imslp_page": "Nocturnes, Op.27 (Chopin, Frédéric)",
        "duration_min": 6.0,
        "duration_label": "约 6 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "夜曲", "深情", "忧郁"],
        "intro": "公认肖邦艺术境界最高的夜曲之一，左手如丝绒般连绵的十二连音伴奏托起美声歌剧般的二重唱旋律。比大众熟知的 Op.9 No.2 更深邃，极显点歌品味。",
    },
    {
        "uid": "chopin-berceuse",
        "composer_cat": "Chopin, Frédéric",
        "title_orig": "Berceuse in D-flat major, Op.57",
        "title_zh": "降 D 大调摇篮曲 Op.57",
        "imslp_page": "Berceuse, Op.57 (Chopin, Frédéric)",
        "duration_min": 5.0,
        "duration_label": "约 5 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "夜曲", "安可小品", "精致", "懂行冷门"],
        "intro": "左手几乎全曲固定在同一个摇篮般的低音律动上，右手却织出 16 层如蕾丝与星尘般越发精妙的花腔变奏，最终在极弱音中安然入梦，是极考控制力的精品安可曲。",
    },
    {
        "uid": "chopin-barcarolle",
        "composer_cat": "Chopin, Frédéric",
        "title_orig": "Barcarolle in F-sharp major, Op.60",
        "title_zh": "升 F 大调船歌 Op.60",
        "imslp_page": "Barcarolle, Op.60 (Chopin, Frédéric)",
        "duration_min": 9.0,
        "duration_label": "约 8–9 分钟",
        "is_large_work": True,
        "era": "浪漫",
        "tags": ["浪漫", "水景", "辉煌", "深情"],
        "intro": "肖邦晚期的巅峰单乐章杰作，以威尼斯贡多拉的摇曳节拍承载近乎歌剧式的炽热爱情与暮色余晖，从静谧到绚烂一气呵成。",
    },
    {
        "uid": "chopin-ballade-1",
        "composer_cat": "Chopin, Frédéric",
        "title_orig": "Ballade No.1 in G minor, Op.23",
        "title_zh": "g 小调第一叙事曲 Op.23",
        "imslp_page": "Ballade No.1, Op.23 (Chopin, Frédéric)",
        "duration_min": 9.5,
        "duration_label": "约 9–10 分钟",
        "is_large_work": True,
        "era": "浪漫",
        "tags": ["浪漫", "炫技", "忧郁", "辉煌"],
        "intro": "浪漫主义钢琴叙事史诗的开山之作，从神秘的低语序奏一路推进到惊涛骇浪的急板尾声，戏剧张力拉满，几乎是每位音乐会钢琴家的灵魂保留曲目。",
    },
    {
        "uid": "chopin-etude-25-1",
        "composer_cat": "Chopin, Frédéric",
        "title_orig": "Étude in A-flat major, Op.25 No.1 (Aeolian Harp)",
        "title_zh": "降 A 大调练习曲 Op.25 No.1《风神竖琴》",
        "imslp_page": "Etudes, Op.25 (Chopin, Frédéric)",
        "duration_min": 2.5,
        "duration_label": "约 2.5 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "安可小品", "练习曲", "夜曲"],
        "intro": "舒曼听完肖邦本人演奏后盛赞它“仿佛一片翻涌的和声海洋，唯有一支清澈的旋律浮在水面”。短小唯美，非常适合作为轻盈华丽的安可点歌。",
    },
    {
        "uid": "chopin-mazurka-17-4",
        "composer_cat": "Chopin, Frédéric",
        "title_orig": "Mazurka in A minor, Op.17 No.4",
        "title_zh": "a 小调玛祖卡 Op.17 No.4",
        "imslp_page": "Mazurkas, Op.17 (Chopin, Frédéric)",
        "duration_min": 4.5,
        "duration_label": "约 4–5 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "舞曲", "忧郁", "懂行冷门"],
        "intro": "肖邦最私密、最具哀愁气质的玛祖卡之一，开头与结尾都悬停在未解决的和弦叹息里。真正懂肖邦的钢琴家对玛祖卡的钟爱往往超过大曲。",
    },
    # --- 李斯特 ---
    {
        "uid": "liszt-un-sospiro",
        "composer_cat": "Liszt, Franz",
        "title_orig": "3 Études de concert, S.144 No.3 (Un sospiro)",
        "title_zh": "音乐会练习曲《叹息》S.144 No.3",
        "imslp_page": "3 Études de concert, S.144 (Liszt, Franz)",
        "duration_min": 5.5,
        "duration_label": "约 5–6 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "炫技", "练习曲", "深情"],
        "intro": "双手如竖琴般波浪交叉，把一支温柔深情的旋律在左右手之间无缝接力，既有李斯特的浪漫诗意，又有赏心悦目的舞台视觉效果。",
    },
    {
        "uid": "liszt-consolation-3",
        "composer_cat": "Liszt, Franz",
        "title_orig": "Consolations, S.172 No.3 (Lento placido)",
        "title_zh": "降 D 大调第三安慰曲 S.172 No.3",
        "imslp_page": "Consolations, S.172 (Liszt, Franz)",
        "duration_min": 4.5,
        "duration_label": "约 4–5 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "夜曲", "安可小品", "治愈"],
        "intro": "褪去一切炫技光环的李斯特，极度宁静温润，带有肖邦夜曲般的呼吸感。非常适合在激烈演奏之后点来抚平情绪。",
    },
    {
        "uid": "liszt-sonetto-104",
        "composer_cat": "Liszt, Franz",
        "title_orig": "Années de pèlerinage II, S.161 No.5 (Sonetto 104 del Petrarca)",
        "title_zh": "彼特拉克十四行诗第 104 号 S.161 No.5",
        "imslp_page": "Années de pèlerinage II, S.161 (Liszt, Franz)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "深情", "辉煌", "忧郁"],
        "intro": "源自意大利文艺复兴诗句“我找不到和平，也无力作战”，把歌剧咏叹调式的炽热倾诉浓缩进钢琴独奏里，是李斯特最具文学深度的抒情杰作之一。",
    },
    # --- 巴赫 ---
    {
        "uid": "bach-siloti-bminor",
        "composer_cat": "Bach, Johann Sebastian",
        "title_orig": "Prelude in E minor, BWV 855a (Siloti 改编 b 小调前奏曲)",
        "title_zh": "b 小调前奏曲（西洛蒂改编版）",
        "imslp_page": "Prelude in B minor (Siloti, Alexander)",
        "duration_min": 3.5,
        "duration_label": "约 3–4 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "安可小品", "忧郁", "前奏曲", "夜曲"],
        "intro": "拉赫玛尼诺夫表兄西洛蒂据巴赫 BWV 855a 改编的钢琴安可神曲：左手深沉的咏叹线条配上右手绵密的十六分音符雨丝，吉利尔斯、索科洛夫都爱在音乐会尾声加演。",
    },
    {
        "uid": "bach-italian-concerto",
        "composer_cat": "Bach, Johann Sebastian",
        "title_orig": "Italian Concerto in F major, BWV 971",
        "title_zh": "意大利协奏曲 BWV 971（纯键盘独奏）",
        "imslp_page": "Italian Concerto, BWV 971 (Bach, Johann Sebastian)",
        "duration_min": 13.0,
        "duration_label": "全曲约 13 分钟（单乐章 4 分钟）",
        "is_large_work": True,
        "era": "巴洛克",
        "tags": ["巴洛克", "辉煌", "古典"],
        "intro": "虽名为“协奏曲”，实为纯键盘独奏杰作——巴赫用一台键盘的强弱对比模拟出乐队全奏与独奏对话，第一与第三乐章阳光灿烂，第二乐章则是极美的咏叹调。",
    },
    {
        "uid": "bach-wtc1-csharpm",
        "composer_cat": "Bach, Johann Sebastian",
        "title_orig": "Well-Tempered Clavier I, BWV 849 (Prelude & Fugue in C-sharp minor)",
        "title_zh": "平均律第一册 升 c 小调前奏曲与赋格 BWV 849",
        "imslp_page": "Das wohltemperierte Klavier I, BWV 846-869 (Bach, Johann Sebastian)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "忧郁", "前奏曲", "复调"],
        "intro": "平均律中最庄严深沉的五声部三重赋格之一，十字架动机层层叠起，宛如一座在键盘上拔地而起的哥特教堂。",
    },
    {
        "uid": "bach-partita-1",
        "composer_cat": "Bach, Johann Sebastian",
        "title_orig": "Partita No.1 in B-flat major, BWV 825 (可点 Praeludium / Gigue)",
        "title_zh": "降 B 大调第一帕蒂塔 BWV 825",
        "imslp_page": "Partita in B-flat major, BWV 825 (Bach, Johann Sebastian)",
        "duration_min": 5.0,
        "duration_label": "单乐章 2–4 分钟 / 全曲约 17 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "舞曲", "安可小品"],
        "intro": "巴赫键盘组曲中最明朗优雅的一套，前奏曲如清晨微风，终曲吉格的双手交叉跳动更是俏皮过瘾。",
    },
    # --- 斯卡拉蒂 ---
    {
        "uid": "scarlatti-k141",
        "composer_cat": "Scarlatti, Domenico",
        "title_orig": "Keyboard Sonata in D minor, K.141 (L.422)",
        "title_zh": "d 小调奏鸣曲 K.141（托卡塔）",
        "imslp_page": "Keyboard Sonata in D minor, K.141 (Scarlatti, Domenico)",
        "duration_min": 4.0,
        "duration_label": "约 4 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "西班牙", "炫技", "安可小品"],
        "intro": "玛塔·阿格里奇最爱的标志性安可曲之一！连珠炮般的同音轮指模仿西班牙吉他扫弦，热烈干脆、火花四溅，极度适合给高手现场点歌。",
    },
    {
        "uid": "scarlatti-k380",
        "composer_cat": "Scarlatti, Domenico",
        "title_orig": "Keyboard Sonata in E major, K.380 (L.23)",
        "title_zh": "E 大调奏鸣曲 K.380",
        "imslp_page": "Keyboard Sonata in E major, K.380 (Scarlatti, Domenico)",
        "duration_min": 4.5,
        "duration_label": "约 4–5 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "安可小品", "古典"],
        "intro": "霍洛维茨最著名的唱片开场名曲之一，明朗的号角回声与宫廷游行队列般的从容步态，听感既高贵又让人心情大好。",
    },
    {
        "uid": "scarlatti-k87",
        "composer_cat": "Scarlatti, Domenico",
        "title_orig": "Keyboard Sonata in B minor, K.87 (L.33)",
        "title_zh": "b 小调奏鸣曲 K.87",
        "imslp_page": "Keyboard Sonata in B minor, K.87 (Scarlatti, Domenico)",
        "duration_min": 5.0,
        "duration_label": "约 5 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "忧郁", "夜曲", "懂行冷门"],
        "intro": "一反斯卡拉蒂常见的欢快炫技，呈现出罕见的深沉复调与静谧哀伤，像黄昏里的一首无词祷歌。",
    },
    # --- 勃拉姆斯 ---
    {
        "uid": "brahms-118-2",
        "composer_cat": "Brahms, Johannes",
        "title_orig": "6 Klavierstücke, Op.118 No.2 (Intermezzo in A major)",
        "title_zh": "A 大调间奏曲 Op.118 No.2",
        "imslp_page": "6 Klavierstücke, Op.118 (Brahms, Johannes)",
        "duration_min": 6.0,
        "duration_label": "约 6 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "深情", "忧郁", "夜曲", "安可小品"],
        "intro": "勃拉姆斯晚年献给克拉拉·舒曼的深情情书。秋意浓厚、克制而滚烫，中段转入升 f 小调的卡农对位更是催人泪下，是无数钢琴家心中的白月光。",
    },
    {
        "uid": "brahms-117-1",
        "composer_cat": "Brahms, Johannes",
        "title_orig": "3 Intermezzi, Op.117 No.1 (E-flat major)",
        "title_zh": "降 E 大调间奏曲 Op.117 No.1（苏格兰摇篮曲）",
        "imslp_page": "3 Intermezzi, Op.117 (Brahms, Johannes)",
        "duration_min": 5.0,
        "duration_label": "约 5 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "夜曲", "忧郁", "治愈"],
        "intro": "勃拉姆斯自称这三首间奏曲是“我悲伤的摇篮曲”。主旋律藏在中声部大拇指之下，外声部轻柔包裹，极度考验触键的温厚与平衡。",
    },
    {
        "uid": "brahms-79-2",
        "composer_cat": "Brahms, Johannes",
        "title_orig": "2 Rhapsodies, Op.79 No.2 (G minor)",
        "title_zh": "g 小调第二狂想曲 Op.79 No.2",
        "imslp_page": "2 Rhapsodies, Op.79 (Brahms, Johannes)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "辉煌", "忧郁"],
        "intro": "如交响乐般厚重峻峭的戏剧性独奏曲，不安的三连音与澎湃和弦一开场就牢牢抓住全场注意力。",
    },
    # --- 舒伯特 ---
    {
        "uid": "schubert-90-3",
        "composer_cat": "Schubert, Franz",
        "title_orig": "4 Impromptus, D.899 (Op.90) No.3 in G-flat major",
        "title_zh": "降 G 大调即兴曲 D.899 No.3",
        "imslp_page": "4 Impromptus, D.899 (Schubert, Franz)",
        "duration_min": 6.0,
        "duration_label": "约 6 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "夜曲", "深情", "治愈"],
        "intro": "六降号的降 G 大调赋予它近乎天鹅绒的暗哑光泽，无止境流动的六连音下飘着舒伯特最纯粹的歌唱性旋律，安静却有直击人心的力量。",
    },
    {
        "uid": "schubert-142-2",
        "composer_cat": "Schubert, Franz",
        "title_orig": "4 Impromptus, D.935 (Op.142) No.2 in A-flat major",
        "title_zh": "降 A 大调即兴曲 D.935 No.2",
        "imslp_page": "4 Impromptus, D.935 (Schubert, Franz)",
        "duration_min": 7.0,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "舞曲", "深情", "安可小品"],
        "intro": "朴素端庄的慢速小步舞曲主题与中段如泉水般涌动的三连音形成温柔对照，越是返璞归真的乐谱越能听出钢琴家的格调。",
    },
    # --- 舒曼 ---
    {
        "uid": "schumann-arabeske",
        "composer_cat": "Schumann, Robert",
        "title_orig": "Arabeske in C major, Op.18",
        "title_zh": "C 大调阿拉伯风格曲 Op.18",
        "imslp_page": "Arabeske, Op.18 (Schumann, Robert)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "深情", "安可小品"],
        "intro": "舒曼旅居维也纳思念克拉拉时写下的轻盈回旋曲，尤其结尾那一小段如梦似幻的宣叙调尾声，往往是整场音乐会最让人屏息的瞬间。",
    },
    {
        "uid": "schumann-widmung",
        "composer_cat": "Schumann, Robert",
        "title_orig": "Widmung, S.566 (舒曼原曲 / 李斯特钢琴独奏改编《奉献》)",
        "title_zh": "奉献（舒曼-李斯特）",
        "imslp_page": "Widmung, S.566 (Liszt, Franz)",
        "duration_min": 4.0,
        "duration_label": "约 4 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "深情", "辉煌", "安可小品"],
        "intro": "舒曼写给克拉拉的新婚情歌，经李斯特改编为钢琴独奏后成为浪漫派最炙手可热的安可曲：炽热告白、圣洁赞美诗中段与灿烂琶音一气呵成。",
    },
    # --- 拉赫玛尼诺夫 ---
    {
        "uid": "rach-32-5",
        "composer_cat": "Rachmaninoff, Sergei",
        "title_orig": "13 Preludes, Op.32 No.5 in G major",
        "title_zh": "G 大调前奏曲 Op.32 No.5",
        "imslp_page": "13 Preludes, Op.32 (Rachmaninoff, Sergei)",
        "duration_min": 3.5,
        "duration_label": "约 3–4 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "前奏曲", "安可小品", "治愈"],
        "intro": "拉赫玛尼诺夫最田园、最阳光的一首前奏曲，像初夏俄罗斯庄园里微风拂过白桦树叶，左手轻盈的五连音与高音铃声般剔透。",
    },
    {
        "uid": "rach-23-4",
        "composer_cat": "Rachmaninoff, Sergei",
        "title_orig": "10 Preludes, Op.23 No.4 in D major",
        "title_zh": "D 大调前奏曲 Op.23 No.4",
        "imslp_page": "10 Preludes, Op.23 (Rachmaninoff, Sergei)",
        "duration_min": 5.0,
        "duration_label": "约 5 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "前奏曲", "深情", "夜曲"],
        "intro": "拉赫为新婚不久的幸福时光写下的暖金色前奏曲，大提琴般浑厚绵长的主题层层堆叠出满溢的温柔与宽广。",
    },
    {
        "uid": "rach-39-5",
        "composer_cat": "Rachmaninoff, Sergei",
        "title_orig": "Études-Tableaux, Op.39 No.5 in E-flat minor",
        "title_zh": "降 e 小调音画练习曲 Op.39 No.5",
        "imslp_page": "Études-Tableaux, Op.39 (Rachmaninoff, Sergei)",
        "duration_min": 5.5,
        "duration_label": "约 5–6 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "炫技", "练习曲", "忧郁"],
        "intro": "气势磅礴如俄罗斯冬夜暴风雪的浪漫主义绝唱，宽广和弦与悲壮旋律把现代三角钢琴的共鸣推到极致。",
    },
    # --- 斯克里亚宾 ---
    {
        "uid": "scriabin-8-12",
        "composer_cat": "Scriabin, Aleksandr",
        "title_orig": "12 Etudes, Op.8 No.12 in D-sharp minor",
        "title_zh": "升 d 小调练习曲 Op.8 No.12《悲怆》",
        "imslp_page": "12 Etudes, Op.8 (Scriabin, Aleksandr)",
        "duration_min": 2.5,
        "duration_label": "约 2.5 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "炫技", "练习曲", "安可小品"],
        "intro": "霍洛维茨一战封神的经典炸场安可曲！左手大幅跃动伴奏配右手燃烧般的八度呐喊，不到三分钟却足以点燃整座音乐厅。",
    },
    {
        "uid": "scriabin-11-1",
        "composer_cat": "Scriabin, Aleksandr",
        "title_orig": "24 Preludes, Op.11 (可任选 No.1 / No.10 / No.11 / No.14)",
        "title_zh": "二十四首前奏曲 Op.11（精选单首）",
        "imslp_page": "24 Preludes, Op.11 (Scriabin, Aleksandr)",
        "duration_min": 2.5,
        "duration_label": "单首约 1.5–3 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "前奏曲", "安可小品", "懂行冷门"],
        "intro": "青年斯克里亚宾致敬肖邦的微缩诗集，既有肖邦式的芳醇诗意，又透出神秘莫测的俄式神经质与星光色彩。",
    },
    {
        "uid": "scriabin-42-5",
        "composer_cat": "Scriabin, Aleksandr",
        "title_orig": "8 Etudes, Op.42 No.5 in C-sharp minor",
        "title_zh": "升 c 小调练习曲 Op.42 No.5",
        "imslp_page": "8 Etudes, Op.42 (Scriabin, Aleksandr)",
        "duration_min": 3.5,
        "duration_label": "约 3–4 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "炫技", "练习曲", "忧郁", "懂行冷门"],
        "intro": "斯克里亚宾中期最具代表性的狂喜与焦灼之作，左手翻滚不止的浪潮与右手呼啸而过的旋律线充满神秘张力。",
    },
    # --- 梅特纳 ---
    {
        "uid": "medtner-26-3",
        "composer_cat": "Medtner, Nikolay",
        "title_orig": "4 Skazki (Fairy Tales), Op.26 No.3 in F minor",
        "title_zh": "f 小调童话故事 Op.26 No.3",
        "imslp_page": "4 Skazki, Op.26 (Medtner, Nikolay)",
        "duration_min": 3.5,
        "duration_label": "约 3–4 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "忧郁", "安可小品", "懂行冷门"],
        "intro": "被拉赫玛尼诺夫誉为“当代最伟大作曲家”的梅特纳最动人的微型叙事诗。表面是一支质朴的俄国民谣，内里却藏着极高超的复调织体，点这首钢琴家一定会两眼放光。",
    },
    {
        "uid": "medtner-51-3",
        "composer_cat": "Medtner, Nikolay",
        "title_orig": "6 Skazki, Op.51 No.3 in A major",
        "title_zh": "A 大调童话故事 Op.51 No.3",
        "imslp_page": "6 Skazki, Op.51 (Medtner, Nikolay)",
        "duration_min": 3.0,
        "duration_label": "约 3 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "安可小品", "懂行冷门"],
        "intro": "灵巧活泼、带点斯拉夫民间童话顽皮气息的小品，节奏微妙而迷人，是行家私藏的冷门宝藏。",
    },
    # --- 福雷 / 普朗克 / 萨蒂 ---
    {
        "uid": "faure-nocturne-6",
        "composer_cat": "Fauré, Gabriel",
        "title_orig": "Nocturne No.6 in D-flat major, Op.63",
        "title_zh": "降 D 大调第六夜曲 Op.63",
        "imslp_page": "Nocturne No.6, Op.63 (Fauré, Gabriel)",
        "duration_min": 8.5,
        "duration_label": "约 8–9 分钟",
        "is_large_work": True,
        "era": "印象派",
        "tags": ["法国", "印象派", "夜曲", "深情", "懂行冷门"],
        "intro": "法国钢琴音乐史的隐秘高峰！开篇如阿尔卑斯山谷晨曦般辽阔圣洁，和声转换如魔术般自然无痕，拉威尔本人对这首曲子推崇备至。",
    },
    {
        "uid": "faure-barcarolle-1",
        "composer_cat": "Fauré, Gabriel",
        "title_orig": "Barcarolle No.1 in A minor, Op.26",
        "title_zh": "a 小调第一船歌 Op.26",
        "imslp_page": "Barcarolle No.1, Op.26 (Fauré, Gabriel)",
        "duration_min": 5.0,
        "duration_label": "约 5 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["法国", "印象派", "水景", "忧郁", "懂行冷门"],
        "intro": "优雅克制的法兰西沙龙气息与细腻的船歌摇摆融为一体，不喧哗却余韵悠长，点给偏爱法派的钢琴家极佳。",
    },
    {
        "uid": "poulenc-improvisation-15",
        "composer_cat": "Poulenc, Francis",
        "title_orig": "Mélancolie, FP 105",
        "title_zh": "忧郁 FP 105",
        "imslp_page": "Mélancolie, FP 105 (Poulenc, Francis)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "现代",
        "tags": ["法国", "忧郁", "夜曲", "懂行冷门"],
        "intro": "普朗克写于 1940 年巴黎陷落前夕的深情长叹，带着香颂式的甜美哀愁与复古浪漫气息，冷门却几乎百听不厌。",
    },
    {
        "uid": "satie-gnossienne-1",
        "composer_cat": "Satie, Erik",
        "title_orig": "Gnossiennes (No.1 Lent)",
        "title_zh": "玄秘曲第一号 (Gnossienne No.1)",
        "imslp_page": "Gnossiennes (Satie, Erik)",
        "duration_min": 3.5,
        "duration_label": "约 3–4 分钟",
        "is_large_work": False,
        "era": "印象派",
        "tags": ["法国", "印象派", "夜曲", "安可小品", "治愈"],
        "intro": "无小节线、带着古希腊调式与神秘装饰音的极简名作，乐谱上写着“用舌尖去思考”之类的奇趣指示，在高手手下极富催眠魅力。",
    },
    # --- 西班牙：格拉纳多斯 / 阿尔贝尼兹 / 蒙波 ---
    {
        "uid": "granados-maiden-nightingale",
        "composer_cat": "Granados, Enrique",
        "title_orig": "Goyescas, Op.11 No.4 (Quejas, o la Maja y el ruiseñor)",
        "title_zh": "叹息，或少女与夜莺（《戈雅之画》第四首）",
        "imslp_page": "Goyescas, Op.11 (Granados, Enrique)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "西班牙",
        "tags": ["西班牙", "浪漫", "夜曲", "深情", "懂行冷门"],
        "intro": "西班牙钢琴文献中最动人的一首月夜咏叹！忧伤的玛哈少女在花园中倾诉心事，尾声高音区则化作清脆灵动的夜莺啼鸣。",
    },
    {
        "uid": "albeniz-triana",
        "composer_cat": "Albéniz, Isaac",
        "title_orig": "Iberia, Book II No.3 (Triana)",
        "title_zh": "特里亚纳（《伊比利亚》第二册第三首）",
        "imslp_page": "Iberia (Albéniz, Isaac)",
        "duration_min": 5.5,
        "duration_label": "约 5–6 分钟",
        "is_large_work": False,
        "era": "西班牙",
        "tags": ["西班牙", "炫技", "辉煌", "舞曲"],
        "intro": "描绘塞维利亚吉普赛街区夜晚的欢腾与响板、吉他声，节奏摇曳炽热，是《伊比利亚》里最常被独立演奏的炫技名篇。",
    },
    {
        "uid": "mompou-cancion-6",
        "composer_cat": "Mompou, Federico",
        "title_orig": "Canciones y danzas (推荐 No.6)",
        "title_zh": "歌与舞（推荐第六号）",
        "imslp_page": "Canciones y danzas (Mompou, Federico)",
        "duration_min": 4.0,
        "duration_label": "约 4 分钟",
        "is_large_work": False,
        "era": "西班牙",
        "tags": ["西班牙", "夜曲", "安可小品", "治愈", "懂行冷门"],
        "intro": "加泰罗尼亚“沉默诗人”蒙波最具代表性的作品，既有极简冥想般的宁静钟声，又带一抹微醺的爵士与民谣暖意，点这首绝对显露骨灰级审美。",
    },
    # --- 莫扎特 / 贝多芬 / 海顿 ---
    {
        "uid": "mozart-fantasia-397",
        "composer_cat": "Mozart, Wolfgang Amadeus",
        "title_orig": "Fantasia in D minor, K.397/385g",
        "title_zh": "d 小调幻想曲 K.397",
        "imslp_page": "Fantasia in D minor, K.397/385g (Mozart, Wolfgang Amadeus)",
        "duration_min": 6.0,
        "duration_label": "约 6 分钟",
        "is_large_work": False,
        "era": "古典",
        "tags": ["古典", "忧郁", "深情"],
        "intro": "莫扎特极具歌剧戏剧感的小调独白，从阴郁叹息与华彩顿挫一路柳暗花明转入明媚的 D 大调尾声，极能听出钢琴家的分句与戏剧分寸。",
    },
    {
        "uid": "mozart-rondo-511",
        "composer_cat": "Mozart, Wolfgang Amadeus",
        "title_orig": "Rondo in A minor, K.511",
        "title_zh": "a 小调回旋曲 K.511",
        "imslp_page": "Rondo in A minor, K.511 (Mozart, Wolfgang Amadeus)",
        "duration_min": 9.5,
        "duration_label": "约 9–10 分钟",
        "is_large_work": True,
        "era": "古典",
        "tags": ["古典", "忧郁", "懂行冷门"],
        "intro": "莫扎特晚期最深邃的钢琴单乐章杰作，半音阶叹息宛如预先预告了肖邦的到来，被许多钢琴家视为“最难演好却最动人”的莫扎特。",
    },
    {
        "uid": "beethoven-bagatelle-126",
        "composer_cat": "Beethoven, Ludwig van",
        "title_orig": "6 Bagatelles, Op.126 (推荐 No.1 或 No.5)",
        "title_zh": "六首钢琴小品 Op.126（贝多芬最后钢琴作品）",
        "imslp_page": "6 Bagatelles, Op.126 (Beethoven, Ludwig van)",
        "duration_min": 4.0,
        "duration_label": "单首约 2.5–4 分钟",
        "is_large_work": False,
        "era": "古典",
        "tags": ["古典", "安可小品", "治愈", "懂行冷门"],
        "intro": "贝多芬晚年写完《第九交响曲》后的最后一组钢琴作品，精炼到极致，每一首都是浓缩的哲思与星光，比点三大奏鸣曲更显内行。",
    },
    {
        "uid": "beethoven-tempest",
        "composer_cat": "Beethoven, Ludwig van",
        "title_orig": "Piano Sonata No.17 in D minor, Op.31 No.2 (The Tempest)",
        "title_zh": "d 小调第十七钢琴奏鸣曲《暴风雨》Op.31 No.2",
        "imslp_page": "Piano Sonata No.17, Op.31 No.2 (Beethoven, Ludwig van)",
        "duration_min": 14.0,
        "duration_label": "单乐章 5–7 分钟 / 全曲约 22 分钟",
        "is_large_work": True,
        "era": "古典",
        "tags": ["古典", "浪漫", "忧郁", "辉煌"],
        "intro": "以神秘的慢速琶音问句与狂飙快板交替开场，终乐章马蹄般永不停歇的十六分音符极具宿命感。",
    },
    # --- 门德尔松 / 格里格 / 普罗科菲耶夫 / 柴可夫斯基 / 拉莫 ---
    {
        "uid": "mendelssohn-rondo-capriccioso",
        "composer_cat": "Mendelssohn, Felix",
        "title_orig": "Rondo capriccioso in E major/minor, Op.14",
        "title_zh": "回旋随想曲 Op.14",
        "imslp_page": "Rondo capriccioso, Op.14 (Mendelssohn, Felix)",
        "duration_min": 6.5,
        "duration_label": "约 6–7 分钟",
        "is_large_work": False,
        "era": "浪漫",
        "tags": ["浪漫", "炫技", "安可小品"],
        "intro": "先是一段温润抒情的 E 大调行板引子，紧接着骤然跳入精灵般轻盈飞舞的 e 小调急板，干净利落、听感极爽。",
    },
    {
        "uid": "grieg-notturno",
        "composer_cat": "Grieg, Edvard",
        "title_orig": "Lyric Pieces, Book V, Op.54 No.4 (Notturno)",
        "title_zh": "夜曲（《抒情小品》Op.54 No.4）",
        "imslp_page": "Lyric Pieces, Op.54 (Grieg, Edvard)",
        "duration_min": 4.5,
        "duration_label": "约 4–5 分钟",
        "is_large_work": False,
        "era": "北欧",
        "tags": ["北欧", "浪漫", "夜曲", "安可小品", "治愈"],
        "intro": "挪威峡湾夏夜的清冽微风，带着北欧民谣式的温柔调式色彩与鸟鸣颤音，静谧而极有画面感。",
    },
    {
        "uid": "prokofiev-visions-fugitives",
        "composer_cat": "Prokofiev, Sergey",
        "title_orig": "Visions fugitives, Op.22 (可任选 3–5 首连演)",
        "title_zh": "瞬间幻影 Op.22（微缩音画集）",
        "imslp_page": "Visions fugitives, Op.22 (Prokofiev, Sergey)",
        "duration_min": 4.0,
        "duration_label": "单首 1 分钟 / 选演 3–5 首约 4 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "现代", "安可小品", "懂行冷门"],
        "intro": "20 首如电影蒙太奇般的微缩钢琴诗，时而琉璃般脆弱，时而带点俄罗斯讽刺幽默，极适合让钢琴家即兴挑几首串烧。",
    },
    {
        "uid": "prokofiev-suggestion-diabolique",
        "composer_cat": "Prokofiev, Sergey",
        "title_orig": "4 Pieces, Op.4 No.4 (Suggestion diabolique)",
        "title_zh": "魔鬼的诱惑 Op.4 No.4",
        "imslp_page": "4 Pieces, Op.4 (Prokofiev, Sergey)",
        "duration_min": 3.0,
        "duration_label": "约 3 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "现代", "炫技", "安可小品"],
        "intro": "普罗科菲耶夫 17 岁震惊圣彼得堡音乐学院的“坏小子”代表作！鬼魅低音、尖锐节奏与狂暴收尾，作为震撼安可再过瘾不过。",
    },
    {
        "uid": "tchaikovsky-seasons-october",
        "composer_cat": "Tchaikovsky, Pyotr",
        "title_orig": "The Seasons, Op.37a No.10 (October: Autumn Song)",
        "title_zh": "十月·秋之歌（《四季》Op.37a）",
        "imslp_page": "The Seasons, Op.37a (Tchaikovsky, Pyotr)",
        "duration_min": 4.5,
        "duration_label": "约 4–5 分钟",
        "is_large_work": False,
        "era": "俄派",
        "tags": ["俄派", "浪漫", "忧郁", "安可小品"],
        "intro": "配托尔斯泰诗句“秋天来了，落叶满地”，满溢俄罗斯式的深沉叹息与歌唱性，真挚动人。",
    },
    {
        "uid": "rameau-rappel-oiseaux",
        "composer_cat": "Rameau, Jean-Philippe",
        "title_orig": "Pièces de clavecin (1724) — Le rappel des oiseaux",
        "title_zh": "鸟鸣的呼唤（古键琴曲集）",
        "imslp_page": "Pièces de clavecin (Rameau, Jean-Philippe)",
        "duration_min": 3.0,
        "duration_label": "约 3 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "法国", "安可小品", "懂行冷门"],
        "intro": "法国巴洛克大师拉莫的精灵小品，清脆的装饰音把林间百鸟啁啾活灵活现地搬到现代钢琴上，索科洛夫音乐会的常客。",
    },
    {
        "uid": "couperin-barricades",
        "composer_cat": "Couperin, François",
        "title_orig": "Pièces de clavecin, Livre II, Ordre 6 — Les Barricades Mystérieuses",
        "title_zh": "神秘的屏障",
        "imslp_page": "Pièces de clavecin, Livre 2 (Couperin, François)",
        "duration_min": 3.0,
        "duration_label": "约 3 分钟",
        "is_large_work": False,
        "era": "巴洛克",
        "tags": ["巴洛克", "法国", "安可小品", "治愈", "懂行冷门"],
        "intro": "法国巴洛克最令人着迷的“鲁特琴风格”连音织体，像在时间里轻轻打转的琥珀万花筒，极富催眠美感与极高艺术格调。",
    },
]


def _http_get_json(url: str, timeout: int = 10) -> dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def _resolve_query(raw_query: str) -> tuple[list[str], list[str], str]:
    """解析用户的模糊输入 -> (匹配作曲家分类列表, 匹配风格标签列表, 原始清理词)"""
    q = (raw_query or "").strip()
    if not q:
        return [], [], ""
    q_low = q.lower()
    matched_composers: list[str] = []
    for cat, aliases in COMPOSER_ALIASES.items():
        if any(a.lower() in q_low or q_low in a.lower() for a in aliases if len(a) >= 2):
            matched_composers.append(cat)

    matched_styles: list[str] = []
    for style, kws in STYLE_KEYWORDS.items():
        if any(k.lower() in q_low for k in kws):
            matched_styles.append(style)

    return matched_composers, matched_styles, q


def _imslp_find_composer_category(query: str) -> str | None:
    """当用户输了精选库别名之外的作曲家（如 Kapustin / Godowsky），实时去 IMSLP 查精确作曲家分类"""
    params = {
        "action": "query",
        "list": "search",
        "srnamespace": 14,
        "srsearch": query,
        "srlimit": 8,
        "format": "json",
    }
    try:
        data = _http_get_json(IMSLP_API + "?" + urllib.parse.urlencode(params), timeout=8)
        for item in data.get("query", {}).get("search", []):
            title = str(item.get("title", ""))
            # IMSLP 作曲家分类通常是 "Category:Surname, Firstname"
            if title.startswith("Category:") and "," in title and "/" not in title and "For " not in title:
                return title[len("Category:"):]
    except Exception:
        return None
    return None


def _imslp_fetch_solo_piano_works(composer_cat: str, allow_large: bool = False) -> list[dict[str, Any]]:
    """通过 IMSLP 官方 MediaWiki API 实时抓取某作曲家的纯钢琴独奏作品列表（排除四手/双钢/协奏曲）"""
    params = {
        "action": "query",
        "generator": "categorymembers",
        "gcmtitle": f"Category:{composer_cat}",
        "gcmlimit": 100,
        "prop": "categories",
        "clcategories": "Category:For piano|Category:For piano 4 hands|Category:For 2 pianos|Category:For piano, orchestra",
        "cllimit": "max",
        "format": "json",
    }
    data = _http_get_json(IMSLP_API + "?" + urllib.parse.urlencode(params), timeout=10)
    pages = list((data.get("query", {}).get("pages", {}) or {}).values())
    results: list[dict[str, Any]] = []
    exclude_title_re = re.compile(
        r"\b(concerto|symphony|quartet|quintet|trio|duo|song|lied|lieder|vocal|choir|chorus|opera|exercise|scale|fragment|sketch|arrangement)\b",
        re.IGNORECASE,
    )
    large_title_re = re.compile(r"\b(sonata|sonate|suite|partita|ballade|variations|cycle)\b", re.IGNORECASE)

    for p in pages:
        title = str(p.get("title", "")).strip()
        if not title or title.startswith("Category:"):
            continue
        cats = {c.get("title", "") for c in p.get("categories", [])}
        if "Category:For piano" not in cats:
            continue
        if cats & {"Category:For piano 4 hands", "Category:For 2 pianos", "Category:For piano, orchestra"}:
            continue
        if exclude_title_re.search(title):
            continue
        is_large = bool(large_title_re.search(title))
        if (not allow_large) and is_large:
            continue

        # 去掉末尾 "(Composer)" 得到干净曲名
        clean_title = re.sub(r"\s*\([^)]+\)\s*$", "", title).strip()
        composer_display = COMPOSER_ZH_MAP.get(composer_cat, composer_cat)
        results.append({
            "uid": "imslp:" + re.sub(r"[^a-zA-Z0-9]+", "-", title.lower()).strip("-")[:64],
            "composer_cat": composer_cat,
            "composer": composer_display,
            "title_orig": clean_title,
            "title_zh": "",
            "imslp_page": title,
            "imslp_url": imslp_wiki_url(title),
            "duration_min": 10.0 if is_large else 4.5,
            "duration_label": "中大型独奏作品（建议点其中一乐章）" if is_large else "钢琴独奏小品 / 单乐章（IMSLP 实时检索）",
            "is_large_work": is_large,
            "era": "IMSLP 实时发掘",
            "tags": ["钢琴独奏", "IMSLP实时", "冷门探索"],
            "intro": (
                f"从 IMSLP 官方 `For piano`（纯钢琴独奏）分类实时抽出的 {composer_display} 独奏作品《{clean_title}》。"
                "已自动排除协奏曲、四手联弹与重奏编制，链接为 IMSLP 官方词条直达。你可以点开链接浏览不同版本乐谱，或点下方按钮让本地 Qwen4 补充曲目背景导赏。"
            ),
            "source": "imslp_live",
        })
    return results


def _format_curated_item(item: dict[str, Any]) -> dict[str, Any]:
    composer_display = COMPOSER_ZH_MAP.get(item["composer_cat"], item["composer_cat"])
    return {
        "uid": item["uid"],
        "composer_cat": item["composer_cat"],
        "composer": composer_display,
        "title_orig": item["title_orig"],
        "title_zh": item["title_zh"],
        "imslp_page": item["imslp_page"],
        "imslp_url": imslp_wiki_url(item["imslp_page"]),
        "duration_min": item["duration_min"],
        "duration_label": item["duration_label"],
        "is_large_work": item["is_large_work"],
        "era": item["era"],
        "tags": list(item.get("tags", [])),
        "intro": item["intro"],
        "source": "curated",
    }


def draw_solo_piano_piece(
    query: str = "",
    allow_large: bool = False,
    force_imslp_live: bool = False,
    exclude_uids: set[str] | None = None,
    last_uid: str = "",
) -> dict[str, Any]:
    """
    核心抽签接口：
    1. 解析模糊作曲家名与风格词；
    2. 过滤已点过/已跳过曲目，并按 allow_large 筛选；
    3. 优先从高品味精选库抽取；若未覆盖（例如冷门作曲家或精选已抽完）或用户指定 force_imslp_live，
       自动实时查询 IMSLP 官方 MediaWiki API 的纯钢琴独奏分类！
    """
    excluded = set(exclude_uids or set())
    matched_composers, matched_styles, clean_q = _resolve_query(query)

    # 1. 若未强制 IMSLP 全库现抓，先在精选库筛选
    pool: list[dict[str, Any]] = []
    if not force_imslp_live:
        for item in CURATED_REPERTOIRE:
            if (not allow_large) and item["is_large_work"]:
                continue
            if matched_composers and item["composer_cat"] not in matched_composers:
                continue
            if matched_styles:
                item_tokens = set(item.get("tags", [])) | {item.get("era", "")}
                if not (item_tokens & set(matched_styles)):
                    continue
            # 如果用户输了具体词但既没命中作曲家也没命中风格，尝试标题/介绍子串匹配
            if clean_q and not matched_composers and not matched_styles:
                hay = f"{item['title_orig']} {item['title_zh']} {item['composer_cat']} {' '.join(item['tags'])} {item['intro']}".lower()
                if clean_q.lower() not in hay:
                    continue
            pool.append(_format_curated_item(item))

        fresh_pool = [x for x in pool if x["uid"] not in excluded]
        if len(fresh_pool) > 1 and last_uid:
            no_repeat = [x for x in fresh_pool if x["uid"] != last_uid]
            if no_repeat:
                fresh_pool = no_repeat

        if fresh_pool:
            picked = random.choice(fresh_pool)
            return {
                "ok": True,
                "piece": picked,
                "pool_count": len(fresh_pool),
                "matched_hint": _build_match_hint(matched_composers, matched_styles, clean_q, "精选独奏库"),
            }

    # 2. 实时调用 IMSLP 官方 MediaWiki API 抓取纯钢琴独奏！
    target_cat = None
    if matched_composers:
        target_cat = random.choice(matched_composers)
    elif clean_q and not matched_styles:
        target_cat = _imslp_find_composer_category(clean_q)
    elif not clean_q or force_imslp_live:
        # 全随机 IMSLP 实时盲盒：从经典钢琴作曲家列表随机挑一位
        target_cat = random.choice(list(COMPOSER_ZH_MAP.keys()))

    if target_cat:
        try:
            live_pool = _imslp_fetch_solo_piano_works(target_cat, allow_large=allow_large)
            if not live_pool and not allow_large:
                # 若该作曲家短曲太少，放宽一次
                live_pool = _imslp_fetch_solo_piano_works(target_cat, allow_large=True)
            fresh_live = [x for x in live_pool if x["uid"] not in excluded]
            if len(fresh_live) > 1 and last_uid:
                no_repeat = [x for x in fresh_live if x["uid"] != last_uid]
                if no_repeat:
                    fresh_live = no_repeat
            if fresh_live:
                picked = random.choice(fresh_live)
                return {
                    "ok": True,
                    "piece": picked,
                    "pool_count": len(fresh_live),
                    "matched_hint": _build_match_hint([target_cat], matched_styles, clean_q, "IMSLP 官方实时独奏库"),
                }
        except Exception as exc:
            # 网络受限时友好回退
            if pool:
                picked = random.choice(pool)
                return {
                    "ok": True,
                    "piece": picked,
                    "pool_count": len(pool),
                    "matched_hint": f"本地精选兜底（IMSLP 实时连接超时：{exc}）",
                }
            return {"ok": False, "error": f"IMSLP 实时检索失败：{exc}"}

    # 3. 兜底：若用户筛选条件的曲目全部已点过，提示放开筛选或重抽
    if pool:
        picked = random.choice(pool)
        return {
            "ok": True,
            "piece": picked,
            "pool_count": len(pool),
            "matched_hint": "该条件下的精选曲目都已点过，为你重新抽出一首经典复习",
        }

    return {
        "ok": False,
        "error": f"未找到匹配「{clean_q}」的钢琴独奏作品，建议尝试作曲家英文/中文名（如 拉威尔、肖邦、梅特纳、印象派、巴洛克）或留空全随机。",
    }


def _build_match_hint(composers: list[str], styles: list[str], raw_q: str, source_name: str) -> str:
    parts = [source_name]
    if composers:
        parts.append("作曲家：" + " / ".join(COMPOSER_ZH_MAP.get(c, c) for c in composers[:2]))
    if styles:
        parts.append("风格：" + " · ".join(styles[:3]))
    if not composers and not styles:
        parts.append("全曲库盲盒" if not raw_q else f"关键词：{raw_q}")
    return " ｜ ".join(parts)


def enrich_intro_with_local_qwen4(piece: dict[str, Any]) -> dict[str, Any]:
    """
    可选调用本机离线 Qwen4（遵循 local-llm.md：8080/v1/models 动态取模型 + 显式关思考防截断）。
    仅当用户主动点击「✨ 让 Qwen4 补写深度导赏」时触发；若 8080 未运行则温和提示，不强行占显存。
    """
    try:
        with urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=2) as r:
            if r.status != 200:
                return {"ok": False, "error": "本机 Qwen4 当前处于 0 显存待机，如需 AI 深度导赏请先在主控制台点「启动」。"}
    except Exception:
        return {"ok": False, "error": "本机 Qwen4 当前未启动（0 显存待机中），如需 AI 深度导赏请先在 Qwen4 控制台点「启动」。"}

    # 动态获取模型 ID
    model_id = "Qwen4-35B-A3B"
    try:
        mdata = _http_get_json("http://127.0.0.1:8080/v1/models", timeout=3)
        arr = mdata.get("data") or []
        if arr and isinstance(arr[0], dict) and arr[0].get("id"):
            model_id = arr[0]["id"]
    except Exception:
        pass

    prompt = (
        f"请用内行但自然优雅的简体中文，为下面这首钢琴独奏曲写一段 120~180 字的「向专业钢琴家点歌用导赏」：\n"
        f"作曲家：{piece.get('composer', '')}\n"
        f"曲名：{piece.get('title_orig', '')} {piece.get('title_zh', '')}\n"
        f"要求：1) 简述创作背景或音乐性格；2) 点出最值得听的钢琴演奏亮点（如声部、踏板、触键或情绪转折）；"
        f"3) 禁止编造不存在的编号或虚假轶事，直接输出正文。"
    )
    payload = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": "你是一位古典钢琴文献专家，文风克制优雅、言之有物，全程使用简体中文。"},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.4,
        "max_tokens": 450,
        "reasoning_effort": "off",
        "chat_template_kwargs": {"enable_thinking": False},
    }
    req = urllib.request.Request(
        "http://127.0.0.1:8080/v1/chat/completions",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        content = (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
        if not content:
            return {"ok": False, "error": "本地 Qwen4 返回空内容"}
        return {"ok": True, "intro": content, "model": model_id}
    except Exception as exc:
        return {"ok": False, "error": f"调用本地 Qwen4 失败：{exc}"}

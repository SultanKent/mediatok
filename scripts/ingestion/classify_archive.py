"""Conservative local classification of minimal public TikTok metadata excerpts."""
import collections
import datetime
import json
import pathlib
import random
import re
import sys
import unicodedata

BASE = pathlib.Path(__file__).resolve().parent
PROVENANCE = json.loads((BASE / 'dataset-provenance.json').read_text())
DATASET = PROVENANCE['id']
REVISION = PROVENANCE['sha']
SOURCE = f'https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/tiktok_video_user_data.parquet'
SHA256 = '037b614040cad425da5efde24a1eed8f64f28ec19ad6e62f818d431eba15597f'

def plain(x):
    return unicodedata.normalize('NFKC', x).casefold()

def compact(x):
    return re.sub(r'[^\w]+', '', plain(x), flags=re.UNICODE)

def alias_position(text, normalized, alias, positions):
    """Find a title at a lexical boundary, not inside unrelated words.

    In particular Orsted must not match *worsted* yarn and ReZero must not
    match *MaitreZero*.  Hashtag variants such as #NarutoShippuden are valid.
    """
    offset = 0
    while True:
        at = normalized.find(alias, offset)
        if at < 0:
            return None
        before = text[positions[at] - 1] if positions[at] else ''
        final = positions[at + len(alias) - 1] + 1
        span = text[positions[at]:final]
        after = text[final:]
        left_ok = not before or (not before.isalnum() and before != '@')
        right_ok = not after or not after[0].isalnum() or len(alias) >= 10
        if not right_ok:
            right_ok = any(after.startswith(suffix) for suffix in ('edit', 'anime', 'amv', 'manga', 'shippuden', 'quotes', 'cosplay', 'fyp', 'greyrat'))
        if left_ok and right_ok and not any(mark in span for mark in ('#', '@', '|')):
            return at
        offset = at + 1

WORLD_DATA = json.loads((BASE / 'worlds.json').read_text())
WORLDS = {w['series']: w for w in WORLD_DATA}
ALIASES = {
    'Mushoku Tensei': ['mushokutensei', 'rudeusgreyrat', 'rudeus', 'orsted', 'roxymigurdia', 'реинкарнациябезработного'],
    'Higurashi': ['higurashi', 'rika furude', 'rikafurude', 'whentheycry'],
    'Reverend Insanity': ['reverendinsanity', 'fangyuan', 'bainingbing', 'masterofgu'],
    'Subahibi': ['subahibi', 'subarashikihibi', 'wonderfuleveryday', 'mamiyatakuji', 'yukiminakami'],
    'Usogui': ['usogui', 'bakumadarame', 'kirumasouichi', 'souichikiruma'],
    'Berserk': ['berserk', 'gutsedit', 'griffithedit', 'berserkmanga'],
    'Neon Genesis Evangelion': ['evangelion', 'shinjiikari', 'ayanamirei', 'asukalangley', 'асукалэнгли'],
    'Re:Zero': ['rezero', 'natsukisubaru', 'subarunatsuki', 'rezeroedit'],
    'Lord of the Mysteries': ['lordofthemysteries', 'lordofmysteries', 'kleinmoretti', 'lotm', 'повелительтайн'],
    'Umineko': ['umineko', 'ushiromiya', 'bernkas t el'.replace(' ', ''), 'beatriceumineko'],
    'Vagabond': ['vagabondmanga', 'vagabondedit', 'miyamotomusashi', 'takehikoinoue'],
    'Monster': ['johanliebert', 'johanlibert', 'kenzotenma', 'monsteranime', 'monstermanga', 'naokiurasawa'],
    'Fight Club': ['fightclub', 'tylerdurden', 'бойцовскийклуб'],
    'Mr. Robot': ['mrrobot', 'elliotalderson', 'misterrobot', 'мистерробот'],
    'Akagi': ['akagishigeru', 'shigeruakagi', 'akagiedit'],
    'Classroom of the Elite': ['classroomoftheelite', 'ayanokoji', 'ayanokouji', 'kiyotakaayanokoji', 'класспревосходства'],
    'Bungo Stray Dogs': ['bungostraydogs', 'bungoustraydogs', 'dazaiosamu', 'osamudazai', 'chuuyanakahara'],
    'Dexter': ['dextermorgan', 'dexteredit', 'dexterresurrection', 'dexteroriginalsin', 'dexternewblood'],
    'Breaking Bad': ['breakingbad', 'walterwhite', 'jessepinkman', 'вовсетяжкие'],
    'Hannibal': ['hanniballecter', 'hannibaledit', 'hannibalnbc', 'willgraham'],
    'Dune': ['duneedit', 'dunemovie', 'paulatreides', 'duneparttwo'],
    'American Psycho': ['americanpsycho', 'patrickbateman', 'американскийпсихопат'],
    'Death Note': ['deathnote', 'lightyagami', 'yagamilight', 'тетрадьсмерти'],
    'BoJack Horseman': ['bojackhorseman', 'bojackedit', 'коньбоджек'],
    'The Last of Us': ['thelastofus', 'tlou', 'elliewilliams', 'joelmiller'],
    'Red Dead Redemption 2': ['reddeadredemption', 'rdr2', 'arthurmorgan', 'johnmarston', 'dutchvanderlinde'],
    'The House in Fata Morgana': ['thehouseinfatamorgana', 'fatamorgana', 'fatamoru'],
    'Cry of Fear': ['cryoffear', 'simonhenriksson'],
    'Detroit: Become Human': ['detroitbecomehuman', 'connorrk800', 'dbhgame'],
    'Dies Irae': ['diesiraeedit', 'diesiraevn', 'renfujii', 'reinhardheydrichanime'],
    'The Climber': ['kokounohito', 'theclimbermanga', 'moribuntarou'],
    'Land of the Lustrous': ['landofthelustrous', 'housekinokuni', 'phosphophyllite'],
    'Metal Gear Rising: Revengeance': ['metalgearrising', 'mgrr', 'jetstreamsam', 'revengeance'],
    'Naruto': ['naruto', 'uchiha', 'hatakekakashi', 'kakashihatake', 'narutouzumaki', 'borutouzumaki', 'sasukeuchiha', 'madarauchiha', 'itachiuchiha', 'obitouchiha'],
    'Tokyo Ghoul': ['tokyoghoul', 'kanekiken', 'kenkaneki', 'токийскийгуль'],
    'The Boys': ['homelander', 'billybutcher', 'theboysedit', 'theboysprime', 'theboysseason'],
    'Resident Evil': ['residentevil', 'leonskennedy', 'leonkennedy', 'adawong', 'jillvalentine'],
    'Bleach': ['ichigokurosaki', 'kurosakiichigo', 'sosukeaizen', 'sousukeaizen', 'bleachtybw', 'bleachanime', 'bleachedit'],
    'Fate': ['fatestaynight', 'fategrandorder', 'fatezero', 'fatetheanime', 'rin tohsaka', 'artoriapendragon'],
    'Manhunt': ['manhuntgame', 'manhuntedit', 'jamesearlcash'],
    'Vinland Saga': ['vinlandsaga', 'thorfinn', 'askeladd'],
    'Steins;Gate': ['steinsgate', 'okaberintarou', 'rintarouokabe', 'kurisumakise'],
    'The Mentalist': ['thementalist', 'patrickjane', 'simonbakeredit'],
    'Hotline Miami': ['hotlinemiami'],
    'Chainsaw Man': ['chainsawman', 'chainsawm an'.replace(' ', ''), 'denjiedit', 'makimaedit', 'человекбензопила'],
    'Tsukihime': ['tsukihime', 'arcu eid'.replace(' ', ''), 'tohnoshiki'],
    'Batman': ['batmanedit', 'brucewayne', 'batmanmovie', 'darkknight', 'thebatman'],
    'Sekiro': ['sekiro', 'shadow sdietwice'.replace(' ', '')],
    'Attack on Titan': ['attackontitan', 'shingekinokyojin', 'erenyeager', 'erenjaeger', 'leviackerman', 'атакатитанов'],
    "Omniscient Reader's Viewpoint": ['omniscientreader', 'kimdokja', 'yoojoonghyuk', 'всеведущийчитатель'],
    'Interstellar': ['interstellaredit', 'interstellarmovie', 'interstellarscene'],
    'The Walking Dead': ['thewalkingdead', 'rickgrimes', 'daryldixon', 'neganedit', 'carlgrimes'],
    'Code Geass': ['codegeass', 'lelouch', 'кодгиас'],
    'Blade Runner 2049': ['bladerunner', 'officerkedit', 'replicantedit'],
    'Batman: Arkham': ['batmanarkham', 'arkhamknight', 'arkhamcity', 'arkhamasylum'],
    'Jujutsu Kaisen': ['jujutsukaisen', 'gojosatoru', 'satorugojo', 'sukuna', 'jjk', 'toji fushiguro', 'megumifushiguro', 'магіческаябитва'],
    'One Piece': ['monkeydluffy', 'roronoazoro', 'onepieceanime', 'onepieceedit', 'luffyedit', 'zoroedit'],
    'Dark': ['darknetflix', 'darkseries', 'jonaskahnwald'],
    'The Silence of the Lambs': ['thesilenceofthelambs', 'claricestarling'],
    '86': ['eightysixanime', '86anime', 'shineinouzen', 'vladilenamilize'],
    'Lost': ['lostseries', 'lostedit', 'losttvshow', 'johnlockeedit'],
    'Baby Driver': ['babydriver'],
    'Drive': ['drive2011', 'driveedit', 'drivemovie'],
    'Joker': ['jokeredit', 'jokermovie', 'arthurfleck'],
    'Better Call Saul': ['bettercallsaul', 'saulgoodman', 'jimmymcgill'],
    'Peaky Blinders': ['peakyblinders', 'thomasshelby', 'tommyshelby'],
    'No Country for Old Men': ['nocountryforoldmen', 'antonchigurh'],
    'John Wick': ['johnwick', 'бабаягаджон'],
    'Daredevil': ['daredeviledit', 'mattmurdock', 'daredevilbornagain'],
    'True Detective': ['truedetective', 'rustcohle'],
}
EXTRA_WORLDS = {
    'Demon Slayer': ('Аниме', ['demonslayer', 'kimetsunoyaiba', 'kamadotanjiro', 'tanjirokamado', 'yoriichi', 'клинокрассекающийдемонов']),
    'Hunter x Hunter': ('Аниме', ['hunterxhunter', 'killuazoldyck', 'gonfreecss', 'kurapika']),
    'Frieren': ('Аниме', ['frieren', 'sousounofrieren', 'провожающаявпоследнийпуть']),
    'My Hero Academia': ('Аниме', ['myheroacademia', 'bokunohero', 'izukumidoriya', 'katsukibakugo']),
    'Dragon Ball': ('Аниме', ['dragonball', 'songokuedit', 'gokuedit', 'vegetaedit']),
    'Dandadan': ('Аниме', ['dandadan', 'dandad an'.replace(' ', '')]),
    'Blue Lock': ('Аниме', ['bluelock', 'isagiyoichi', 'rin itoshi']),
    'My Dress-Up Darling': ('Аниме', ['mydressupdarling', 'sonobisquedoll', 'marinkitagawa', 'kitagawamarin']),
    'The Quintessential Quintuplets': ('Аниме', ['quintessentialquintuplets', 'gotoubunnohanayome', 'ninonakano', 'mikunakano']),
    'Konosuba': ('Аниме', ['konosuba', 'meguminedit', 'satoukazuma']),
    'Horimiya': ('Аниме', ['horimiya', 'izumimiyamura']),
    'Date A Live': ('Аниме', ['datealive', 'kurumitokisaki', 'tokisakikurumi']),
    'Alya Sometimes Hides Her Feelings in Russian': ('Аниме', ['alyasometimeshidesherfeelingsinrussian', 'roshidere', 'alisamikhailovna']),
    'The Fragrant Flower Blooms with Dignity': ('Аниме', ['kaoruhanawarintosaku', 'fragrantflowerblooms', 'wagurikaoruko']),
    'Chained Soldier': ('Аниме', ['chainedsoldier', 'matoseiheinoslave']),
    'Darling in the Franxx': ('Аниме', ['darlinginthefranxx', 'zerotwoedit']),
    'Genshin Impact': ('Игры', ['genshinimpact', 'геншинимпакт']),
    'Honkai: Star Rail': ('Игры', ['honkaistarrail', 'honkaiedit']),
    'Blue Archive': ('Игры', ['bluearchive', 'takashihoshino']),
    'Uma Musume': ('Игры', ['umamusume', 'mejirodober']),
    'Wuthering Waves': ('Игры', ['wutheringwaves']),
    'Zenless Zone Zero': ('Игры', ['zenlesszonezero']),
    'Solo Leveling': ('Манга', ['sololeveling', 'sungjinwoo', 'поднятиеуровняводиночку']),
    'You': ('Кино и сериалы', ['joegoldberg', 'younetflix', 'you2018']),
    'Rurouni Kenshin': ('Аниме', ['rurounikenshin', 'himurakenshin', 'kenshinhimura', 'samuraix']),
    'Spider-Man': ('Кино и сериалы', ['spiderman', 'homemaranha', 'homenaranha', 'spiderverse', 'milesmorales']),
    'Metal Gear Solid': ('Игры', ['metalgearsolid', 'metalgearonline']),
    'From': ('Кино и сериалы', ['fromtvshow', 'fromtvseries', 'fromhorror', 'frommgm']),
    'Marvel': ('Кино и сериалы', ['versãomarvel', 'marveledit', 'marvelcinematicuniverse', 'marvelstudios', 'marvelcomics', 'avengers']),
    'Uzumaki': ('Манга', ['uzumakianime', 'uzumakijunjiito', 'junjiitouzumaki']),
}
for title, (category, aliases) in EXTRA_WORLDS.items():
    WORLDS[title] = {'series': title, 'category': category, 'characters': []}
    ALIASES[title] = aliases
for title, world in WORLDS.items():
    ALIASES.setdefault(title, [])
    for character in world['characters']:
        if len(character.split()) >= 2:
            ALIASES[title].append(compact(character))

PATTERNS = [(title, [compact(a) for a in aliases]) for title, aliases in ALIASES.items()]
ANIME_TAG = re.compile(r'^(?:anime|animes|animeedit|animeedits|animetok|animetiktok|animeamv|amv|аниме|анимеэдит|анимеэдиты|аниметок|амв|manga|mangaedit|manhwa|manhwaedit|манга|манхва|анимеэдиты)(?:s|\d{1,2})?$')
PROMO = re.compile(r'\b(?:discount\s+code|promo\s+code|shop\s+now|order\s+now|link\s+in\s+(?:my\s+)?bio|tiktokshop|shopaffiliate|flashsale|wigshop|freeshipping)\b')
BAD_MEDIA = re.compile(r'#(?:hentai|rule34|r34|nsfw|porn|onlyfans)\b')
SPAM_TEMPLATE = re.compile(r'piezo\s*electric|piezoelectric|countless commuters|millions of commuters|footsteps.{0,80}electric|피에조|전기\s*타일|圧電\s*タイル|ピエゾ\s*電気\s*タイル|ninja legend returns|jjk\s*design|gamingencentive|this game is way more addictive than i expected', re.DOTALL)
PROMO_EXTRA = re.compile(r'tiktokshop|whatnot\.com/invite/|\buse\s+(?:my\s+)?code\s+\w+|\bget\s*\$\d+\s*(?:for\s*)?free|\bfight\s*club\s*energy|#(?:animeshirts|animemerch|animefashion|plushshop)|newest anime shirt|c[oó]digo\s+(?:de\s+)?(?:descuento|promo)|cupom\s+(?:de\s+)?desconto|промокод|order\s+via\s+bio|search\s+for\s+code\s+f888|link\s+(?:na|en|em|da|no)\s+bio|cinefy')
AMV_BRAND = re.compile(r'voiceofsunnah|voiceislamic|hausaislamictiktok|ahlussaunnahmediavoices|ইসলাম ভিডিও')

def classify(caption):
    text = plain(caption)
    if PROMO.search(text) or PROMO_EXTRA.search(text) or BAD_MEDIA.search(text):
        return None, 'promotion-or-explicit-tags'
    if SPAM_TEMPLATE.search(text):
        return None, 'known-promotional-spam-template'
    if text.count('\u200e') >= 20:
        return None, 'invisible-character-padding-spam'
    if AMV_BRAND.search(text):
        return None, 'amv-non-anime-brand'
    normalized = compact(text)
    tags = [compact(t) for t in re.findall(r'#([\w]+)', text)]
    tagset = set(tags)
    if len(tags) >= 30:
        return None, 'hashtag-stuffing'
    if tagset & {'ad', 'ads', 'sponsored', 'sponsor', 'paidpartnership', 'affiliate', 'advertisement', 'anuncio', 'publi', 'реклама'}:
        return None, 'declared-advertisement'
    if tagset & {'ufc', 'mma', 'ufcedit', 'football', 'footballedit', 'soccer', 'boxing', 'nba'}:
        return None, 'sports-hashtags-with-unrelated-fandom'
    anime_tag = any(ANIME_TAG.fullmatch(t) for t in tags)
    strong_anime = any(t in {'amv', 'амв', 'аниметок'} or
                       ('anime' in t and any(s in t for s in ('edit', 'amv', 'moment', 'clip', 'quote', 'meme'))) or
                       ('аниме' in t and any(s in t for s in ('эдит', 'амв', 'цитат', 'моменты')))
                       for t in tags)
    strong_anime = strong_anime or any(t in {'mangaedit', 'mangaedits', 'manhwaedit', 'manhwaedits', 'мангаэдит', 'манхваэдит'} for t in tags)
    paired_context = bool(tagset & {'otaku', 'weeb', 'animefyp', 'animetiktok', 'animetok', 'animequotes', 'cosplay'}) or len(tagset & {'anime', 'manga', 'manhwa', 'manhua', 'аниме', 'манга', 'манхва'}) >= 2
    anime = strong_anime or (anime_tag and paired_context)
    medium = bool(tagset & {'anime', 'animes', 'manga', 'manhwa', 'manhua', 'аниме', 'манга', 'манхва', 'amv', 'novel', 'novels', 'visualnovel', 'lightnovel', 'webnovel', 'новелла', 'новеллы'})
    edit = bool(re.search(r'(?:^|\W)(?:edit|edits|amv|эдит|эдиты)(?:$|\W)', text) or any(t.endswith(('edit', 'edits', 'эдит', 'эдиты')) for t in tags))
    # Ambiguous words require an explicit medium or character context.
    extra = []
    if 'onepiece' in tagset and medium:
        extra.append(('One Piece', 'onepiece'))
    if 'bleach' in tagset and medium:
        extra.append(('Bleach', 'bleach'))
    if 'monster' in tagset and medium:
        extra.append(('Monster', 'monster'))
    if 'vagabond' in tagset and (medium or edit):
        extra.append(('Vagabond', 'vagabond'))
    if 'akagi' in tagset and (medium or edit):
        extra.append(('Akagi', 'akagi'))
    if 'dexter' in tagset and edit:
        extra.append(('Dexter', 'dexter'))
    positions = [i for i, c in enumerate(text) if c.isalnum() or c == '_']
    hits = []
    for title, alias in extra + [(title, alias) for title, aliases in PATTERNS for alias in aliases if alias and alias in normalized]:
        at = alias_position(text, normalized, alias, positions)
        if at is not None:
            hits.append((title, alias, at))
    if hits:
        if len({t for t, _, _ in hits}) >= 7:
            return None, 'unrelated-fandom-stuffing'
        # Prefer the named subject mentioned first, then the most specific alias.
        title, evidence, _ = min(hits, key=lambda pair: (pair[2], -len(pair[1])))
        if title == 'Naruto' and 'uzumaki' in normalized and any(term in normalized for term in ('junjiito', 'tomie')):
            title, evidence = 'Uzumaki', 'uzumaki-with-explicit-junji-ito-context'
        if title == 'Vagabond' and evidence in {'miyamotomusashi', 'takehikoinoue'} and not ('vagabond' in normalized or tagset & {'manga', 'mangaedit', 'mangaedits', 'манга'}):
            return None, 'historical-person-without-manga-context'
        if title == 'The House in Fata Morgana' and evidence == 'fatamorgana' and not ('thehousein' in normalized or 'fatamoru' in normalized or tagset & {'novel', 'visualnovel', 'vn', 'mediatok', 'новелла', 'новеллы'}):
            return None, 'fata-morgana-without-novel-context'
        if title == 'Hannibal' and evidence == 'willgraham' and not any(term in normalized for term in ('hannibal', 'lecter', 'hannigram')):
            return None, 'will-graham-without-fiction-context'
        if evidence in {'jjk', 'lotm', 'tlou'} and not (medium or edit or anime):
            return None, 'ambiguous-short-fandom-acronym'
        if tagset & {'gym', 'gymrat', 'gymmotivation', 'fitness', 'bodybuilding', 'workout', 'fashion', 'beauty', 'grwm', 'makeup', 'nails'} and not (edit or anime):
            return None, 'unrelated-lifestyle-tags'
        category = WORLDS[title]['category']
        if title == 'The Walking Dead':
            category = 'Игры' if any(t in normalized for t in ['telltale', 'clementine', 'leeeverett']) else 'Кино и сериалы'
        return (title, category, evidence), None
    if anime:
        if tagset & {'manga', 'manhwa', 'manhua', 'mangaedit', 'manhwaedit', 'манга', 'манхва'}:
            return ('Манга и манхва', 'Манга', 'explicit-medium-hashtag'), None
        return ('Аниме', 'Аниме', 'explicit-anime-amv-hashtag'), None
    if tagset & {'mediatok', 'медиаток'} and edit:
        return ('Медиаток', 'Медиаток', 'explicit-mediatok-edit-hashtag'), None
    if tagset & {'movieedit', 'movieedits', 'filmedit', 'filmedits', 'cinematok', 'сериалэдит', 'киноэдит'}:
        return ('Кино и сериалы', 'Кино и сериалы', 'explicit-film-edit-hashtag'), None
    return None, 'no-specific-fandom-or-medium'

def main():
    catalog_file = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else BASE / 'existing-catalog.json'
    existing = json.loads(catalog_file.read_text())['videos'] if catalog_file.exists() else []
    existing_ids = {str(v.get('tiktokId')) for v in existing if v.get('provider') == 'tiktok'}
    rows, audit, counts, rejects = [], [], collections.Counter(), collections.Counter()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    for line in (BASE / 'candidates.jsonl').open(encoding='utf-8'):
        r = json.loads(line)
        hit, why = classify(r['caption'])
        if not hit:
            rejects[why] += 1
            continue
        if r['video_id'] in existing_ids:
            rejects['already-in-catalog'] += 1
            continue
        series, category, evidence = hit
        caption = r['caption']
        tags = list(dict.fromkeys(re.findall(r'#([\w]+)', plain(caption))))[:30]
        title = re.sub(r'\s+', ' ', caption).strip()[:220]
        archive = {'datasetUrl': f'https://huggingface.co/datasets/{DATASET}', 'revision': REVISION,
                   'fileUrl': SOURCE, 'fileSha256': SHA256, 'rowKey': r['video_id'],
                   'rowIndex': r['dataset_row_index'], 'rowGroup': r['dataset_row_group'], 'retrievedAt': now,
                   'license': 'MIT', 'attribution': 'EinzzCookie / TikTrack, TikTok Data post + poster metadata'}
        row = {'id': 'tiktok-' + r['video_id'], 'mediaKey': 'tiktok:' + r['video_id'],
               'tiktokId': r['video_id'], 'provider': 'tiktok', 'category': category,
               'series': series, 'character': '', 'title': title,
               'channel': r['display_name'], 'channelUrl': 'https://www.tiktok.com/@' + r['handle'],
               'creatorKnown': True, 'creatorCanonicalValidated': False,
               'url': r['url'], 'thumbnail': None, 'poster': None, 'posterType': 'unavailable',
               'durationSeconds': round(r['duration_ms'] / 1000, 3), 'tags': tags,
               'createdAtUnix': r['created_at_unix'], 'metadataVerified': False,
               'verificationType': 'public-metadata-archive', 'playbackVerified': False,
               'archiveMetadataVerified': True, 'archiveSource': archive, 'metadataSource': SOURCE,
               'sourceCaption': caption, 'classificationEvidence': evidence, 'archiveRecord': r}
        rows.append(row)
        audit.append(r)
        counts[series] += 1
    (BASE / 'tiktok-archive-videos.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2))
    (BASE / 'tiktok-archive-excerpts.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2))
    sample = random.Random(20261205).sample(rows, min(60, len(rows)))
    sample = [{k:r[k] for k in ('tiktokId', 'series', 'category', 'url', 'title', 'classificationEvidence')} for r in sample]
    (BASE / 'quality-sample.json').write_text(json.dumps(sample, ensure_ascii=False, indent=2))
    created = [r['createdAtUnix'] for r in rows if r['createdAtUnix']]
    report = {'newVideos': len(rows), 'seriesCounts': dict(counts.most_common()), 'rejected': dict(rejects),
              'dateMin': datetime.datetime.fromtimestamp(min(created), datetime.timezone.utc).isoformat() if created else None,
              'dateMax': datetime.datetime.fromtimestamp(max(created), datetime.timezone.utc).isoformat() if created else None,
              'metadataVerified': False, 'playbackVerified': False,
              'licenseDeclaration': 'MIT (dataset card; no video content redistributed)',
              'source': f'https://huggingface.co/datasets/{DATASET}/tree/{REVISION}', 'sampleSeed': 20261205}
    (BASE / 'classification-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False), flush=True)

if __name__ == '__main__':
    main()

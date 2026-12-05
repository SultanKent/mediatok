---
license: mit
task_categories:
  - other
tags:
  - tiktok
  - social-media
  - trending
  - verified-users
  - video-metadata
pretty_name: "TikTok Data, post + poster (user) info, ~1 Million"
size_categories:
  - 100K<n<1M
---

# TikTok Data, post + poster (user) info, ~1 Million

**Dataset name:** `EinzzCookie/tiktok-videos-users-info`

This dataset contains a large collection of TikTok video records paired with detailed creator/user information, stored in a single Parquet file (tiktok_video_user_data.parquet, ~3.87 GB). It is derived from TikTok’s internal video (“aweme”) data model and includes both post-level metadata/engagement stats and nested author profile data.

### Source
Collected by [EinzzCookie / TikTrack](https://einzzcookie.org/)  
Telegram: [@einzzcookie](https://t.me/einzzcookie)

### License
MIT

### Contents
The data is structured around TikTok video objects and typically includes (nested or flattened) the following categories of fields:

Video / Content Identifiers & Metadata
- aweme_id / video ID
- create_time
- desc / description (caption)
- duration (and high-precision / ms variants)
- region / region_code
- Language / text-related fields (desc_language, caption info, etc.)
- Content status, review, and visibility flags
- and more...

Engagement / Statistics
- play_count / view counts
- digg_count (likes)
- comment_count
- share_count / repost_count
- collect_count (saves/favorites)
- download_count
- Other counters (forward, lose counts, etc.)
- and more...

Author / User Information (usually under an author object or related fields)
- uid / user_id / author_user_id
- unique_id (username)
- nickname / nick_name
- sec_uid
- signature (bio)
- avatar variants (avatar, avatar_168x168, avatar_300x300, avatar_larger, avatar_uri, etc.)
- follower_count, following_count, aweme_count / video_count
- verified / verification status
- Account-related flags (private, commerce, etc.)
- Region and other profile attributes
- and more...
  
Music / Sound
- Music ID, title, author, duration
- Original sound indicators, PGC flags, and related music metadata
- and more...

Media & Covers
- Cover URLs (cover, origin_cover, dynamic covers, AI covers, etc.)
- Video address / bitrate / play address fields
- Dimensions, ratio, download addresses (including no-watermark variants where present)
- and more...
  
Additional Structured Data
- Hashtags / challenges (cha_list, hashtag IDs/names)
- Text extras / mentions / stickers
- POI / location data (when available)
- Commerce, ad, and branded-content related fields
- Various control, permission, and UI-related flags (comment settings, download settings, share settings, etc.)
- and more...

### Intended Use
- Trend analysis
- Regional content research
- Study of creator behavior
- Social media analytics & research
- and more...

### Limitations & Warnings
- Data is scraped from publicly available TikTok sources
- Not an official TikTok dataset
- Content and metrics can change rapidly
- No video files are included — only metadata
- Users are responsible for complying with TikTok’s Terms of Service, applicable privacy laws (GDPR, CCPA, etc.), and ethical guidelines when using this data
- Do not use this dataset for identifying, profiling, or targeting private individuals in ways that violate privacy regulations

### Citation
If you use this dataset in a paper or project, please cite:

title     = {TikTok Data, post + poster (user) info, ~1 Million},
author    = {EinzzCookie},
year      = {2026},
url       = {https://huggingface.co/datasets/EinzzCookie/tiktok-videos-users-info/},
note      = {Collected via https://einzzcookie.org/}
}

### Contact / Updates
For questions or updated versions:  
Website → https://einzzcookie.org/  
Telegram → @einzzcookie
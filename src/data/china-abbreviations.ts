// One-character short names (简称) of China's provincial-level divisions, for the Characters mode.
//
// Every entry is sourced: `source` is an official government page that prints the short name, and
// `quote` is the phrase it uses. Read in the Geofusion build on 30 Nov – 1 Dec 2026. Pages from
// www.gov.cn/test/2005-08/... are the State Council portal's province profiles, read through the
// Internet Archive (the originals now redirect to the home page).
//
// A division is left out when no official page we could read prints a one-character short name
// (decision, WM, 30 Nov 2026). Left out for now, with the reason:
//   CN-SX 山西   province portal refused automated access; the 2005 gov.cn profile prints none
//   CN-NM 内蒙古  2012 gov.cn profile prints none; regional portal refused access
//   CN-LN 辽宁   provincial overview explains the name but prints no 简称
//   CN-SH 上海   official overview is a PDF only; the 2005 gov.cn profile prints none
//   CN-GD 广东   provincial pages read print none for the province (only for 广南东路)
//   CN-CQ 重庆   municipal portal refused automated access
//   CN-GS 甘肃   provincial overview page not found
//   CN-XJ 新疆   the 2005 gov.cn profile gives "简称新疆" (not one character); not settled
//   CN-HK, CN-MO, CN-TW: no official page read prints a 简称
// These places are still asked in Characters, on the map alone (the short Chinese name would give the
// answer away; WM, 1 Dec 2026). Adding a sourced 简称 later needs only a new entry here with its source.

export type Abbreviation = {
  /** The short name used in questions (the first one the source gives). */
  char: string;
  /** Other one-character short names the same source gives (accepted, shown in the answer). */
  also?: string[];
  source: string;
  quote: string;
};

const GOV_2005 = 'https://web.archive.org/web/2013/http://www.gov.cn/test/2005-08/10/';

export const CHINA_ABBREVIATIONS: Readonly<Record<string, Abbreviation>> = {
  'CN-BJ': { char: '京', source: `${GOV_2005}content_21501.htm`, quote: '北京，简称"京"' },
  'CN-TJ': { char: '津', source: 'https://www.tj.gov.cn/sq/tjgk/tjls/lsyg/', quote: '天津简称津' },
  'CN-HE': { char: '冀', source: 'https://www.hebei.gov.cn/columns/2287a951-8b80-47c8-be3a-ab7983ba5fd0/index.html', quote: '河北（hé běi），简称冀' },
  'CN-JL': { char: '吉', source: 'https://www.jl.gov.cn/shengqing/jlgk/201704/t20170427_2978285.html', quote: '吉林省简称“吉”' },
  'CN-HL': { char: '黑', source: `${GOV_2005}content_21509.htm`, quote: '简称"黑"' },
  'CN-JS': { char: '苏', source: `${GOV_2005}content_21511.htm`, quote: '江苏简称苏' },
  'CN-ZJ': { char: '浙', source: `${GOV_2005}content_21512.htm`, quote: '简称"浙"' },
  'CN-AH': { char: '皖', source: 'https://web.archive.org/web/2013/http://www.gov.cn/test/2009-08/19/content_1396323.htm', quote: '安徽省简称“皖”' },
  'CN-FJ': { char: '闽', source: 'https://www.fujian.gov.cn/zjfj/sqgk/', quote: '福建省简称“闽”' },
  'CN-JX': { char: '赣', source: `${GOV_2005}content_21516.htm`, quote: '江西简称"赣"' },
  'CN-SD': { char: '鲁', source: 'http://www.shandong.gov.cn/art/2024/3/27/art_97866_589882.html', quote: '简称“鲁”' },
  'CN-HA': { char: '豫', source: `${GOV_2005}content_21518.htm`, quote: '河南简称"豫"' },
  'CN-HB': { char: '鄂', source: `${GOV_2005}content_21519.htm`, quote: '简称"鄂"' },
  'CN-HN': { char: '湘', source: 'https://www.hunan.gov.cn/hnszf/jxxx/hngk/sqjs/sqjs.html', quote: '简称“湘”' },
  'CN-GX': { char: '桂', source: `${GOV_2005}content_21524.htm`, quote: '广西壮族自治区简称桂' },
  'CN-HI': { char: '琼', source: 'https://www.hainan.gov.cn/hainan/lsyg/202004/bdfcb8aa5ec14a9c9fabb43e623567a8.shtml', quote: '海南简称“琼”' },
  'CN-SC': { char: '川', also: ['蜀'], source: 'https://www.sc.gov.cn/10462/10778/10876/2019/6/25/047558ef5e5e4c0d8e42e7739a1241b7.shtml', quote: '四川省简称川或蜀' },
  'CN-GZ': { char: '黔', also: ['贵'], source: `${GOV_2005}content_21526.htm`, quote: '贵州省简称“黔”或“贵”' },
  'CN-YN': { char: '云', also: ['滇'], source: `${GOV_2005}content_21527.htm`, quote: '云南简称“云”或“滇”' },
  'CN-XZ': { char: '藏', source: 'https://www.xizang.gov.cn/rsxz/qqjj/201812/t20181221_34484.html', quote: '西藏自治区简称“藏”' },
  'CN-SN': { char: '陕', also: ['秦'], source: `${GOV_2005}content_21530.htm`, quote: '陕西省简称“陕”或“秦”' },
  'CN-QH': { char: '青', source: 'http://www.qinghai.gov.cn/dmqh/glp/', quote: '简称“青”' },
  'CN-NX': { char: '宁', source: `${GOV_2005}content_21537.htm`, quote: '宁夏回族自治区简称宁' },
};

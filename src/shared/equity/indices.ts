/**
 * Indices in the equity section: every NSE and BSE index Kite lists, backtested and screened on their own daily
 * candles — as TradingView's strategy tester does on an index chart. Keys: an NSE index by Kite's symbol
 * ("NIFTY 50", "NIFTY BANK"); a BSE index "BSE:<Kite symbol>" ("BSE:SENSEX"). Never a stock symbol: NSE stock symbols
 * have no spaces or ":" (checked against Kite's lists, 2026-10-21).
 * `tv` = TradingView's symbol (null where TradingView has no chart). Kite adds indices over time — one missing here
 * still loads (group OTHER / BSE, Kite's name, no chart link). Not listed: HANGSENG BEES-NAV (an ETF's NAV, no candles).
 */

export type EqIndexGroup = 'BROAD' | 'SECTOR' | 'THEME' | 'STRATEGY' | 'OTHER' | 'BSE';

export interface EqIndexInfo {
  group: EqIndexGroup;
  name: string;
  tv: string | null;
  /** Futures and options trade on it — under this name (BANKNIFTY, FINNIFTY…), which the search also finds. */
  fno?: string;
}

/** What each group is, as the picker and the stock search show it. */
export const EQ_INDEX_GROUP_LABEL: Record<EqIndexGroup, string> = {
  BROAD: 'Broad-market index',
  SECTOR: 'Sector index',
  THEME: 'Thematic index',
  STRATEGY: 'Strategy / factor index',
  OTHER: 'Bond, volatility or leveraged index',
  BSE: 'BSE index',
};

/** Kite's symbols that are not indices to trade on (an ETF's NAV). */
export const EQ_INDEX_SKIP = new Set(['HANGSENG BEES-NAV']);

export const EQ_INDICES: Record<string, EqIndexInfo> = {
  'NIFTY 100': { group: 'BROAD', name: 'Nifty 100', tv: 'NSE:CNX100' },
  'NIFTY 200': { group: 'BROAD', name: 'Nifty 200', tv: 'NSE:CNX200' },
  'NIFTY 50': { group: 'BROAD', name: 'Nifty 50', tv: 'NSE:NIFTY', fno: 'NIFTY' },
  'NIFTY 500': { group: 'BROAD', name: 'Nifty 500', tv: 'NSE:CNX500' },
  'NIFTY LARGEMID250': { group: 'BROAD', name: 'Nifty LargeMidCap 250', tv: 'NSE:NIFTY_LARGEMID250' },
  'NIFTY MICROCAP250': { group: 'BROAD', name: 'Nifty MicroCap 250', tv: 'NSE:NIFTY_MICROCAP250' },
  'NIFTY MID SELECT': { group: 'BROAD', name: 'Nifty MidCap Select', tv: 'NSE:NIFTY_MID_SELECT', fno: 'MIDCPNIFTY' },
  'NIFTY MIDCAP 100': { group: 'BROAD', name: 'Nifty MidCap 100', tv: 'NSE:CNXMIDCAP' },
  'NIFTY MIDCAP 150': { group: 'BROAD', name: 'Nifty MidCap 150', tv: 'NSE:NIFTYMIDCAP150' },
  'NIFTY MIDCAP 50': { group: 'BROAD', name: 'Nifty MidCap 50', tv: 'NSE:NIFTYMIDCAP50' },
  'NIFTY MIDSML 400': { group: 'BROAD', name: 'Nifty MidSmallCap 400', tv: 'NSE:NIFTYMIDSML400' },
  'NIFTY NEXT 50': { group: 'BROAD', name: 'Nifty Next 50', tv: 'NSE:NIFTYJR', fno: 'NIFTYNXT50' },
  'NIFTY SME EMERGE': { group: 'BROAD', name: 'Nifty SME Emerge', tv: 'NSE:NIFTY_SME_EMERGE' },
  'NIFTY SMLCAP 100': { group: 'BROAD', name: 'Nifty SmallCap 100', tv: 'NSE:CNXSMALLCAP' },
  'NIFTY SMLCAP 250': { group: 'BROAD', name: 'Nifty SmallCap 250', tv: 'NSE:NIFTYSMLCAP250' },
  'NIFTY SMLCAP 50': { group: 'BROAD', name: 'Nifty SmallCap 50', tv: 'NSE:NIFTYSMLCAP50' },
  'NIFTY TOTAL MKT': { group: 'BROAD', name: 'Nifty Total Market', tv: 'NSE:NIFTY_TOTAL_MKT' },
  'NIFTY500 MULTICAP': { group: 'BROAD', name: 'Nifty 500 MultiCap 50:25:25', tv: 'NSE:NIFTY500_MULTICAP' },
  'NIFTY AUTO': { group: 'SECTOR', name: 'Nifty Auto', tv: 'NSE:CNXAUTO' },
  'NIFTY BANK': { group: 'SECTOR', name: 'Nifty Bank', tv: 'NSE:BANKNIFTY', fno: 'BANKNIFTY' },
  'NIFTY CAPITAL MKT': { group: 'SECTOR', name: 'Nifty Capital Markets', tv: 'NSE:NIFTY_CAPITAL_MKT' },
  'NIFTY CHEMICALS': { group: 'SECTOR', name: 'Nifty Chemicals', tv: 'NSE:NIFTY_CHEMICALS' },
  'NIFTY CONSR DURBL': { group: 'SECTOR', name: 'Nifty Consumer Durables', tv: 'NSE:NIFTY_CONSR_DURBL' },
  'NIFTY ENERGY': { group: 'SECTOR', name: 'Nifty Energy', tv: 'NSE:CNXENERGY' },
  'NIFTY FIN SERVICE': { group: 'SECTOR', name: 'Nifty Financial Services', tv: 'NSE:CNXFINANCE', fno: 'FINNIFTY' },
  'NIFTY FINSEREXBNK': { group: 'SECTOR', name: 'Nifty Financial Services Ex-Bank', tv: 'NSE:NIFTY_FINSEREXBNK' },
  'NIFTY FINSRV25 50': { group: 'SECTOR', name: 'Nifty Financial Services 25/50', tv: 'NSE:NIFTYFINSRV25_50' },
  'NIFTY FMCG': { group: 'SECTOR', name: 'Nifty FMCG', tv: 'NSE:CNXFMCG' },
  'NIFTY HEALTHCARE': { group: 'SECTOR', name: 'Nifty Healthcare', tv: 'NSE:NIFTY_HEALTHCARE' },
  'NIFTY IT': { group: 'SECTOR', name: 'Nifty IT', tv: 'NSE:CNXIT' },
  'NIFTY MEDIA': { group: 'SECTOR', name: 'Nifty Media', tv: 'NSE:CNXMEDIA' },
  'NIFTY METAL': { group: 'SECTOR', name: 'Nifty Metal', tv: 'NSE:CNXMETAL' },
  'NIFTY MIDSML HLTH': { group: 'SECTOR', name: 'Nifty MidSmall Healthcare', tv: 'NSE:NIFTY_MIDSML_HLTH' },
  'NIFTY MS FIN SERV': { group: 'SECTOR', name: 'Nifty MidSmall Financial Services', tv: 'NSE:NIFTY_MS_FIN_SERV' },
  'NIFTY MS IT TELCM': { group: 'SECTOR', name: 'Nifty MidSmall IT & Telecom', tv: 'NSE:NIFTY_MS_IT_TELCM' },
  'NIFTY OIL AND GAS': { group: 'SECTOR', name: 'Nifty Oil & Gas', tv: 'NSE:NIFTY_OIL_AND_GAS' },
  'NIFTY PHARMA': { group: 'SECTOR', name: 'Nifty Pharma', tv: 'NSE:CNXPHARMA' },
  'NIFTY PSU BANK': { group: 'SECTOR', name: 'Nifty PSU Bank', tv: 'NSE:CNXPSUBANK' },
  'NIFTY PVT BANK': { group: 'SECTOR', name: 'Nifty Private Bank', tv: 'NSE:NIFTYPVTBANK' },
  'NIFTY REALTY': { group: 'SECTOR', name: 'Nifty Realty', tv: 'NSE:CNXREALTY' },
  'NIFTY500 HEALTH': { group: 'SECTOR', name: 'Nifty 500 Healthcare', tv: 'NSE:NIFTY500_HEALTH' },
  'NIFTY COMMODITIES': { group: 'THEME', name: 'Nifty Commodities', tv: 'NSE:CNXCOMMODITIES' },
  'NIFTY CONSUMPTION': { group: 'THEME', name: 'Nifty India Consumption', tv: 'NSE:CNXCONSUMPTION' },
  'NIFTY CORE HOUSING': { group: 'THEME', name: 'Nifty Core Housing', tv: 'NSE:NIFTY_COREHOUSING' },
  'NIFTY CORP MAATR': { group: 'THEME', name: 'Nifty India Select 5 Corporate Groups (MAATR)', tv: 'NSE:NIFTY_CORP_MAATR' },
  'NIFTY CPSE': { group: 'THEME', name: 'Nifty CPSE', tv: 'NSE:CPSE' },
  'NIFTY EV': { group: 'THEME', name: 'Nifty EV & New Age Automotive', tv: 'NSE:NIFTY_EV' },
  'NIFTY FPI 150': { group: 'THEME', name: 'Nifty India FPI 150', tv: 'NSE:NIFTY_FPI_150' },
  'NIFTY GROWSECT 15': { group: 'THEME', name: 'Nifty Growth Sectors 15', tv: 'NSE:NI15' },
  'NIFTY HOUSING': { group: 'THEME', name: 'Nifty Housing', tv: 'NSE:NIFTY_HOUSING' },
  'NIFTY IND DEFENCE': { group: 'THEME', name: 'Nifty India Defence', tv: 'NSE:NIFTY_IND_DEFENCE' },
  'NIFTY IND DIGITAL': { group: 'THEME', name: 'Nifty India Digital', tv: 'NSE:NIFTY_IND_DIGITAL' },
  'NIFTY IND TOURISM': { group: 'THEME', name: 'Nifty India Tourism', tv: 'NSE:NIFTY_IND_TOURISM' },
  'NIFTY INDIA MFG': { group: 'THEME', name: 'Nifty India Manufacturing', tv: 'NSE:NIFTY_INDIA_MFG' },
  'NIFTY INFRA': { group: 'THEME', name: 'Nifty Infrastructure', tv: 'NSE:CNXINFRA' },
  'NIFTY INFRALOG': { group: 'THEME', name: 'Nifty India Infrastructure & Logistics', tv: 'NSE:NIFTY_INFRALOG' },
  'NIFTY INTERNET': { group: 'THEME', name: 'Nifty India Internet', tv: 'NSE:NIFTY_INTERNET' },
  'NIFTY IPO': { group: 'THEME', name: 'Nifty IPO', tv: 'NSE:NIFTY_IPO' },
  'NIFTY MNC': { group: 'THEME', name: 'Nifty MNC', tv: 'NSE:CNXMNC' },
  'NIFTY MOBILITY': { group: 'THEME', name: 'Nifty Mobility', tv: 'NSE:NIFTY_MOBILITY' },
  'NIFTY MS IND CONS': { group: 'THEME', name: 'Nifty MidSmall India Consumption', tv: 'NSE:NIFTY_MS_IND_CONS' },
  'NIFTY MULTI INFRA': { group: 'THEME', name: 'Nifty 500 Multicap Infrastructure 50:30:20', tv: 'NSE:NIFTY_MULTI_INFRA' },
  'NIFTY MULTI MFG': { group: 'THEME', name: 'Nifty 500 Multicap India Manufacturing 50:30:20', tv: 'NSE:NIFTY_MULTI_MFG' },
  'NIFTY NEW CONSUMP': { group: 'THEME', name: 'Nifty India New Age Consumption', tv: 'NSE:NIFTY_NEW_CONSUMP' },
  'NIFTY NONCYC CONS': { group: 'THEME', name: 'Nifty Non-Cyclical Consumer', tv: 'NSE:NIFTY_NONCYC_CONS' },
  'NIFTY PSE': { group: 'THEME', name: 'Nifty PSE', tv: 'NSE:CNXPSE' },
  'NIFTY RAILWAYS PSU': { group: 'THEME', name: 'Nifty India Railways PSU', tv: 'NSE:NIFTY_RAILWAYSPSU' },
  'NIFTY RURAL': { group: 'THEME', name: 'Nifty Rural', tv: 'NSE:NIFTY_RURAL' },
  'NIFTY SERV SECTOR': { group: 'THEME', name: 'Nifty Services Sector', tv: 'NSE:CNXSERVICE' },
  'NIFTY SHARIAH 25': { group: 'THEME', name: 'Nifty Shariah 25', tv: 'NSE:NIFTY_SHARIAH_25' },
  'NIFTY TATA 25 CAP': { group: 'THEME', name: 'Nifty Tata Group 25% Cap', tv: 'NSE:NIFTY_TATA_25_CAP' },
  'NIFTY TRANS LOGIS': { group: 'THEME', name: 'Nifty Transportation & Logistics', tv: 'NSE:NIFTY_TRANS_LOGIS' },
  'NIFTY WAVES': { group: 'THEME', name: 'Nifty Waves', tv: 'NSE:NIFTY_WAVES' },
  'NIFTY100 ENHANCED ESG': { group: 'THEME', name: 'Nifty 100 Enhanced ESG', tv: 'NSE:NIFTY100_ENH_ESG' },
  'NIFTY100 ESG': { group: 'THEME', name: 'Nifty 100 ESG', tv: 'NSE:NIFTY100_ESG' },
  'NIFTY100ESGSECLDR': { group: 'THEME', name: 'Nifty 100 ESG Sector Leaders', tv: 'NSE:NIFTY100ESGSECLDR' },
  'NIFTY50 SHARIAH': { group: 'THEME', name: 'Nifty 50 Shariah', tv: 'NSE:NIFTY50_SHARIAH' },
  'NIFTY500 SHARIAH': { group: 'THEME', name: 'Nifty 500 Shariah', tv: 'NSE:NIFTY500_SHARIAH' },
  'NIFTYCONGLOMERATE': { group: 'THEME', name: 'Nifty Conglomerate 50', tv: 'NSE:NIFTYCONGLOMERATE' },
  'NIFTY ALPHA 50': { group: 'STRATEGY', name: 'Nifty Alpha 50', tv: 'NSE:NIFTYALPHA50' },
  'NIFTY ALPHALOWVOL': { group: 'STRATEGY', name: 'Nifty Alpha Low Volatility 30', tv: 'NSE:NIFTYALPHALOWVOL' },
  'NIFTY AQL 30': { group: 'STRATEGY', name: 'Nifty Alpha Quality Low-Volatility 30', tv: 'NSE:NIFTY_AQL_30' },
  'NIFTY AQLV 30': { group: 'STRATEGY', name: 'Nifty Alpha Quality Value Low-Volatility 30', tv: 'NSE:NIFTY_AQLV_30' },
  'NIFTY DIV OPPS 50': { group: 'STRATEGY', name: 'Nifty Dividend Opportunities 50', tv: 'NSE:CNXDIVIDOPPT' },
  'NIFTY HIGHBETA 50': { group: 'STRATEGY', name: 'Nifty High Beta 50', tv: 'NSE:NIFTY_HIGHBETA_50' },
  'NIFTY LOW VOL 50': { group: 'STRATEGY', name: 'Nifty Low Volatility 50', tv: 'NSE:NIFTY_LOW_VOL_50' },
  'NIFTY M150 QLTY50': { group: 'STRATEGY', name: 'Nifty MidCap 150 Quality 50', tv: 'NSE:NIFTY_M150_QLTY50' },
  'NIFTY MID LIQ 15': { group: 'STRATEGY', name: 'Nifty MidCap Liquid 15', tv: 'NSE:NIFTYMIDLIQ15' },
  'NIFTY MULTI MQ 50': { group: 'STRATEGY', name: 'Nifty 500 Multicap Momentum Quality 50', tv: 'NSE:NIFTY_MULTI_MQ_50' },
  'NIFTY QLTY LV 30': { group: 'STRATEGY', name: 'Nifty Quality Low-Volatility 30', tv: 'NSE:NIFTY_QLTY_LV_30' },
  'NIFTY SML250 Q50': { group: 'STRATEGY', name: 'Nifty Smallcap 250 Quality 50', tv: 'NSE:NIFTY_SML250_Q50' },
  'NIFTY TMMQ 50': { group: 'STRATEGY', name: 'Nifty Total Market Momentum Quality 50', tv: 'NSE:NIFTY_TMMQ_50' },
  'NIFTY TOP 10 EW': { group: 'STRATEGY', name: 'Nifty Top 10 Equal Weight', tv: 'NSE:NIFTY_TOP_10_EW' },
  'NIFTY TOP 15 EW': { group: 'STRATEGY', name: 'Nifty Top 15 Equal Weight', tv: 'NSE:NIFTY_TOP_15_EW' },
  'NIFTY TOP 20 EW': { group: 'STRATEGY', name: 'Nifty Top 20 Equal Weight', tv: 'NSE:NIFTY_TOP_20_EW' },
  'NIFTY100 ALPHA 30': { group: 'STRATEGY', name: 'Nifty 100 Alpha 30', tv: 'NSE:NIFTY100_ALPHA_30' },
  'NIFTY100 EQL WGT': { group: 'STRATEGY', name: 'Nifty 100 Equal Weight', tv: 'NSE:NIFTY100EQUALWEIGHT' },
  'NIFTY100 LIQ 15': { group: 'STRATEGY', name: 'Nifty 100 Liquid 15', tv: 'NSE:LIX15' },
  'NIFTY100 LOWVOL30': { group: 'STRATEGY', name: 'Nifty 100 Low Volatility 30', tv: 'NSE:NIFTY100LOWVOL30' },
  'NIFTY100 QUALTY30': { group: 'STRATEGY', name: 'Nifty 100 Quality 30', tv: 'NSE:NIFTYQUALITY30' },
  'NIFTY200 ALPHA 30': { group: 'STRATEGY', name: 'Nifty 200 Alpha 30', tv: 'NSE:NIFTY200_ALPHA_30' },
  'NIFTY200 QUALTY30': { group: 'STRATEGY', name: 'Nifty 200 Quality 30', tv: 'NSE:NIFTY200QUALTY30' },
  'NIFTY200 VALUE 30': { group: 'STRATEGY', name: 'Nifty 200 Value 30', tv: 'NSE:NIFTY200_VALUE_30' },
  'NIFTY200MOMENTM30': { group: 'STRATEGY', name: 'Nifty 200 Momentum 30', tv: 'NSE:NIFTY200MOMENTM30' },
  'NIFTY50 EQL WGT': { group: 'STRATEGY', name: 'Nifty 50 Equal Weight', tv: 'NSE:NIFTY50EQUALWEIGHT' },
  'NIFTY50 VALUE 20': { group: 'STRATEGY', name: 'Nifty 50 Value 20', tv: 'NSE:NIFTY50_VALUE_20' },
  'NIFTY500 EQUAL WEIGHT': { group: 'STRATEGY', name: 'Nifty 500 Equal Weight', tv: 'NSE:NIFTY500_EW' },
  'NIFTY500 FLEXICAP': { group: 'STRATEGY', name: 'Nifty 500 Flexicap Quality 30', tv: 'NSE:NIFTY500_FLEXICAP' },
  'NIFTY500 LMS EQL': { group: 'STRATEGY', name: 'Nifty 500 LargeMidSmall Equal-Cap Weighted', tv: 'NSE:NIFTY500_LMS_EQL' },
  'NIFTY500 LOWVOL50': { group: 'STRATEGY', name: 'Nifty 500 Low Volatility 50', tv: 'NSE:NIFTY500_LOWVOL50' },
  'NIFTY500 MQVLV50': { group: 'STRATEGY', name: 'Nifty 500 Multifactor MQVLv 50', tv: 'NSE:NIFTY500_MQVLV50' },
  'NIFTY500 QLTY50': { group: 'STRATEGY', name: 'Nifty 500 Quality 50', tv: 'NSE:NIFTY500_QLTY50' },
  'NIFTY500 VALUE 50': { group: 'STRATEGY', name: 'Nifty 500 Value 50', tv: 'NSE:NIFTY500_VALUE_50' },
  'NIFTY500MOMENTM50': { group: 'STRATEGY', name: 'Nifty 500 Momentum 50', tv: 'NSE:NIFTY500MOMENTM50' },
  'NIFTYM150MOMNTM50': { group: 'STRATEGY', name: 'Nifty MidCap 150 Momentum 50', tv: 'NSE:NIFTYM150MOMNTM50' },
  'NIFTYMS400 MQ 100': { group: 'STRATEGY', name: 'Nifty MidSmallcap 400 Momentum Quality 100', tv: 'NSE:NIFTYMS400_MQ_100' },
  'NIFTYSML250MQ 100': { group: 'STRATEGY', name: 'Nifty Smallcap 250 Momentum Quality 100', tv: 'NSE:NIFTYSML250MQ_100' },
  'BHARATBOND-APR30': { group: 'OTHER', name: 'BHARATBOND-APR30', tv: 'NSE:BHARATBOND-APR30' },
  'BHARATBOND-APR31': { group: 'OTHER', name: 'BHARATBOND-APR31', tv: 'NSE:BHARATBOND-APR31' },
  'BHARATBOND-APR32': { group: 'OTHER', name: 'BHARATBOND-APR32', tv: 'NSE:BHARATBOND-APR32' },
  'BHARATBOND-APR33': { group: 'OTHER', name: 'BHARATBOND-APR33', tv: 'NSE:BHARATBOND-APR33' },
  'INDIA VIX': { group: 'OTHER', name: 'India VIX', tv: 'NSE:INDIAVIX' },
  'NIFTY GS 10YR': { group: 'OTHER', name: 'Nifty 10 year Benchmark G-Sec', tv: 'NSE:NIFTYGS10YR' },
  'NIFTY GS 10YR CLN': { group: 'OTHER', name: 'Nifty 10 year Benchmark G-Sec (Clean Price)', tv: 'NSE:NIFTYGS10YRCLN' },
  'NIFTY GS 11 15YR': { group: 'OTHER', name: 'Nifty 11-15 years G-Sec', tv: 'NSE:NIFTYGS11TO15YR' },
  'NIFTY GS 15YRPLUS': { group: 'OTHER', name: 'Nifty 15 years and above G-Sec', tv: 'NSE:NIFTYGS15YRPLUS' },
  'NIFTY GS 4 8YR': { group: 'OTHER', name: 'Nifty 4-8 years G-Sec', tv: 'NSE:NIFTYGS4TO8YR' },
  'NIFTY GS 8 13YR': { group: 'OTHER', name: 'Nifty 8-13 years G-Sec', tv: 'NSE:NIFTYGS8TO13YR' },
  'NIFTY GS COMPSITE': { group: 'OTHER', name: 'Nifty Composite G-Sec', tv: 'NSE:NIFTYGSCOMPOSITE' },
  'NIFTY50 DIV POINT': { group: 'OTHER', name: 'Nifty 50 Dividend Points', tv: 'NSE:NIFTYDIVIDEND' },
  'NIFTY50 PR 1X INV': { group: 'OTHER', name: 'Nifty 50 PR 1x Inverse', tv: 'NSE:NIFTYPR1XINV' },
  'NIFTY50 PR 2X LEV': { group: 'OTHER', name: 'Nifty 50 PR 2x Leverage', tv: 'NSE:NIFTYPR2XLEV' },
  'NIFTY50 TR 1X INV': { group: 'OTHER', name: 'Nifty 50 TR 1x Inverse', tv: 'NSE:NIFTYTR1XINV' },
  'NIFTY50 TR 2X LEV': { group: 'OTHER', name: 'Nifty 50 TR 2x Leverage', tv: 'NSE:NIFTYTR2XLEV' },
  'NIFTY50 USD': { group: 'OTHER', name: 'Nifty 50 USD', tv: 'NSE:NIFTY50_USD' },
  // BSE — keyed 'BSE:<Kite symbol>'
  'BSE:ALLCAP': { group: 'BSE', name: 'BSE AllCap', tv: null },
  'BSE:AUTO': { group: 'BSE', name: 'BSE Auto', tv: 'BSE:AUTO' },
  'BSE:BANKEX': { group: 'BSE', name: 'BSE Bankex', tv: 'BSE:BANK', fno: 'BANKEX' },
  'BSE:BASMTR': { group: 'BSE', name: 'BSE Basic Materials', tv: null },
  'BSE:BHRT22': { group: 'BSE', name: 'BSE Bharat 22', tv: 'BSE:BHRT22' },
  'BSE:BSE 1000': { group: 'BSE', name: 'BSE 1000', tv: 'BSE:BS1000' },
  'BSE:BSE 200 EQUAL WEIGHT': { group: 'BSE', name: 'BSE 200 Equal Weight', tv: 'BSE:200EQW' },
  'BSE:BSE 500 MOMENTUM 50': { group: 'BSE', name: 'BSE 500 Momentum 50', tv: 'BSE:MOME50' },
  'BSE:BSE 500 QUALITY 50': { group: 'BSE', name: 'BSE 500 Quality 50', tv: 'BSE:QUAL50' },
  'BSE:BSE CAPITAL MKTS & INSURANCE': { group: 'BSE', name: 'BSE Capital Markets & Insurance', tv: 'BSE:CAPINS' },
  'BSE:BSE CD': { group: 'BSE', name: 'BSE Consumer Durables', tv: 'BSE:CD' },
  'BSE:BSE CG': { group: 'BSE', name: 'BSE Capital Goods', tv: 'BSE:CG' },
  'BSE:BSE FOCUSED IT': { group: 'BSE', name: 'BSE Focused IT', tv: 'BSE:FOCIT' },
  'BSE:BSE FOCUSED MIDCAP': { group: 'BSE', name: 'BSE Focused MidCap', tv: 'BSE:FOCMID' },
  'BSE:BSE HC': { group: 'BSE', name: 'BSE Health Care', tv: 'BSE:HC' },
  'BSE:BSE HOUSING FINANCE': { group: 'BSE', name: 'BSE Housing Finance', tv: 'BSE:BSHFIN' },
  'BSE:BSE INDIA 150': { group: 'BSE', name: 'BSE India 150', tv: 'BSE:IND150' },
  'BSE:BSE INDIA SECT LEADER': { group: 'BSE', name: 'BSE India Sector Leaders', tv: 'BSE:INSLDR' },
  'BSE:BSE INTERNET ECONOMY': { group: 'BSE', name: 'BSE Internet Economy', tv: 'BSE:INTECO' },
  'BSE:BSE IT': { group: 'BSE', name: 'BSE Information Technology', tv: 'BSE:IT' },
  'BSE:BSE LGMD60:40ST DIV50': { group: 'BSE', name: 'BSE LargeMid (60:40) Stable Dividend 50', tv: 'BSE:BLMD50' },
  'BSE:BSE MIDSMALL PVT BNKS': { group: 'BSE', name: 'BSE MIDSMALL PRIVATE BANKS', tv: 'BSE:BSEMSP' },
  'BSE:BSE POWER & ENERGY': { group: 'BSE', name: 'BSE Power & Energy', tv: 'BSE:POWENE' },
  'BSE:BSE PSU BANK': { group: 'BSE', name: 'BSE PSU Bank', tv: 'BSE:PSUBNK' },
  'BSE:BSE SELECT BUSINESS GROUPS': { group: 'BSE', name: 'BSE Select Business Groups', tv: 'BSE:BBGEFS' },
  'BSE:BSE SENSEX SIXTY': { group: 'BSE', name: 'BSE Sensex 60', tv: 'BSE:SNSX60' },
  'BSE:BSE SENSEX SIXTY 65:35': { group: 'BSE', name: 'BSE Sensex 60 65:35', tv: 'BSE:SS6535' },
  'BSE:BSE SERVICES': { group: 'BSE', name: 'BSE Services', tv: 'BSE:BSESER' },
  'BSE:BSE SME IPO': { group: 'BSE', name: 'BSE SMALL AND MEDIUM ENTERPRISES IPO', tv: 'BSE:SMEIPO' },
  'BSE:BSE100': { group: 'BSE', name: 'BSE 100', tv: 'BSE:BSE100' },
  'BSE:BSE200': { group: 'BSE', name: 'BSE 200', tv: 'BSE:BSE200' },
  'BSE:BSE500': { group: 'BSE', name: 'BSE 500', tv: 'BSE:BSE500' },
  'BSE:BSEDSI': { group: 'BSE', name: 'BSE Dividend Stability', tv: 'BSE:BSEDSI' },
  'BSE:BSEEVI': { group: 'BSE', name: 'BSE Enhanced Value', tv: 'BSE:BSEEVI' },
  'BSE:BSEFMC': { group: 'BSE', name: 'BSE Fast Moving Consumer Goods', tv: 'BSE:FMCG' },
  'BSE:BSEIPO': { group: 'BSE', name: 'BSE IPO', tv: 'BSE:IPO' },
  'BSE:BSELVI': { group: 'BSE', name: 'BSE Low Volatility', tv: 'BSE:BSELVI' },
  'BSE:BSEMOI': { group: 'BSE', name: 'BSE Momentum', tv: 'BSE:BSEMOI' },
  'BSE:BSEPBI': { group: 'BSE', name: 'BSE Private Banks', tv: 'BSE:BSEPBI' },
  'BSE:BSEPSU': { group: 'BSE', name: 'BSE Public Sector', tv: 'BSE:PSU' },
  'BSE:BSEQUI': { group: 'BSE', name: 'BSE Quality', tv: 'BSE:BSEQUI' },
  'BSE:CARBON': { group: 'BSE', name: 'BSE Carbonex', tv: null },
  'BSE:CDGS': { group: 'BSE', name: 'BSE Consumer Discretionary', tv: 'BSE:CONDIS' },
  'BSE:CPSE': { group: 'BSE', name: 'BSE CPSE', tv: 'BSE:CPSE' },
  'BSE:DFRGRI': { group: 'BSE', name: 'BSE Diversified Financials Revenue Growth', tv: 'BSE:DFRGRI' },
  'BSE:DOL100': { group: 'BSE', name: 'BSE Dollex 100', tv: 'BSE:DOLLEX100' },
  'BSE:DOL200': { group: 'BSE', name: 'BSE Dollex 200', tv: 'BSE:DOLLEX200' },
  'BSE:DOL30': { group: 'BSE', name: 'BSE Dollex 30', tv: 'BSE:DOLLEX30' },
  'BSE:ENERGY INDEX': { group: 'BSE', name: 'BSE Energy', tv: 'BSE:ENERGY' },
  'BSE:ESG100': { group: 'BSE', name: 'BSE 100 ESG', tv: 'BSE:ESG100' },
  'BSE:FINANCIAL SERVICES': { group: 'BSE', name: 'BSE Financial Services', tv: 'BSE:FINSER' },
  'BSE:GREENX': { group: 'BSE', name: 'BSE Greenex', tv: null },
  'BSE:INDSTR': { group: 'BSE', name: 'BSE Industrials', tv: 'BSE:INDSTR' },
  'BSE:INFRA INDEX': { group: 'BSE', name: 'BSE INDIA INFRASTRUCTURE', tv: 'BSE:INFRASTRUCTURE' },
  'BSE:LCTMCI': { group: 'BSE', name: 'BSE 100 LargeCap TMC', tv: 'BSE:LCTMCI' },
  'BSE:LMI250': { group: 'BSE', name: 'BSE 250 LargeMidCap', tv: 'BSE:LMI250' },
  'BSE:LRGCAP': { group: 'BSE', name: 'BSE LargeCap', tv: null },
  'BSE:METAL INDEX': { group: 'BSE', name: 'BSE Metal', tv: 'BSE:METAL' },
  'BSE:MFG': { group: 'BSE', name: 'BSE India Manufacturing', tv: 'BSE:MFG' },
  'BSE:MID150 INDEX': { group: 'BSE', name: 'BSE 150 MidCap', tv: 'BSE:MID150' },
  'BSE:MIDCAP INDEX': { group: 'BSE', name: 'BSE MidCap', tv: null },
  'BSE:MIDSEL': { group: 'BSE', name: 'BSE MidCap Select', tv: 'BSE:MIDSEL' },
  'BSE:MSL400': { group: 'BSE', name: 'BSE 400 MidSmallCap', tv: 'BSE:MSL400' },
  'BSE:OILGAS': { group: 'BSE', name: 'BSE Oil & Gas', tv: 'BSE:OILGAS' },
  'BSE:POWER': { group: 'BSE', name: 'BSE Power', tv: 'BSE:POWER' },
  'BSE:REALTY': { group: 'BSE', name: 'BSE Realty', tv: 'BSE:REALTY' },
  'BSE:SENSEX': { group: 'BSE', name: 'BSE Sensex', tv: 'BSE:SENSEX', fno: 'SENSEX' },
  'BSE:SENSEX NEXT 30': { group: 'BSE', name: 'BSE Sensex Next 30', tv: 'BSE:SNXN30' },
  'BSE:SML250': { group: 'BSE', name: 'BSE 250 SmallCap', tv: 'BSE:SML250' },
  'BSE:SMLCAP': { group: 'BSE', name: 'BSE SmallCap', tv: null },
  'BSE:SMLSEL': { group: 'BSE', name: 'BSE SmallCap Select', tv: 'BSE:SMLSEL' },
  'BSE:SNSX50': { group: 'BSE', name: 'BSE Sensex 50', tv: 'BSE:SNSX50', fno: 'SENSEX50' },
  'BSE:SNXT50': { group: 'BSE', name: 'BSE Sensex Next 50', tv: 'BSE:SNXT50' },
  'BSE:TECK': { group: 'BSE', name: 'BSE TECk', tv: 'BSE:TECK' },
  'BSE:TELCOM': { group: 'BSE', name: 'BSE Telecommunication', tv: 'BSE:TELCOM' },
  'BSE:UTILS': { group: 'BSE', name: 'BSE Utilities', tv: 'BSE:UTILS' },
};

/** The key of a BSE index: "BSE:" + Kite's symbol (an NSE index is Kite's symbol itself). */
export const bseIndexKey = (kiteSymbol: string) => `BSE:${kiteSymbol}`;

/** Other names the stock search finds an index by: its F&O name and its TradingView symbol (BANKNIFTY, CNXIT). */
export function indexAliases(symbol: string): string[] {
  const ix = EQ_INDICES[symbol];
  if (!ix) return [];
  return [ix.fno, ix.tv?.slice(ix.tv.indexOf(':') + 1)].filter((a): a is string => !!a);
}

/** The key of a BSE stock: Kite's BSE symbol + ".BSE" ("RAFL.BSE") — an NSE stock is its NSE symbol itself. */
export const bseStockKey = (kiteSymbol: string) => `${kiteSymbol}.BSE`;
export const isBseStock = (symbol: string) => symbol.endsWith('.BSE');
/** A stock's symbol as the exchange writes it (no ".BSE"). */
export const plainSymbol = (symbol: string) => (isBseStock(symbol) ? symbol.slice(0, -4) : symbol);

/** An index rather than a stock (stocks have no spaces or ":"). */
export const isIndexSymbol = (symbol: string) => symbol in EQ_INDICES || symbol.includes(' ') || symbol.includes(':');

/** TradingView's symbol for a stock or index — null when TradingView has no chart for it. TradingView writes NSE's
 *  "-" as "_" (BAJAJ-AUTO → NSE:BAJAJ_AUTO) and keeps "&" (NSE:M&M). */
export function tradingViewSymbol(symbol: string): string | null {
  const ix = EQ_INDICES[symbol];
  if (ix) return ix.tv;
  if (isIndexSymbol(symbol)) return null;
  return isBseStock(symbol) ? `BSE:${plainSymbol(symbol).replace(/-/g, '_')}` : `NSE:${symbol.replace(/-/g, '_')}`;
}

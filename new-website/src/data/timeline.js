// 比特币那些事儿 - 时间轴数据
// 每个节点均映射到真实的电子书章节（chapterId）与历史时期（era），部分节点附可验证链上文物与字节实验室直达 ID

export const timelineEras = [
  { id: 'genesis', name: { zh: '创世纪', en: 'Genesis' }, years: '1976–2009' },
  { id: 'first-steps', name: { zh: '初出茅庐', en: 'First Steps' }, years: '2009–2010' },
  { id: 'rising-storm', name: { zh: '风起云涌', en: 'Rising Storm' }, years: '2011–2012' },
  { id: 'undercurrents', name: { zh: '暗潮汹涌', en: 'Undercurrents' }, years: '2013–2016' },
  { id: 'civil-war', name: { zh: '内战与独立', en: 'Civil War' }, years: '2017' },
  { id: 'suit-revolution', name: { zh: '西装革命', en: 'Suit Revolution' }, years: '2018–2021' },
  { id: 'future-promise', name: { zh: '未来可期', en: 'Future Promise' }, years: '2021–2025' },
];

export const timelineEvents = [
  {
    year: 1976,
    date: '1976',
    chapterId: 1,
    era: 'genesis',
    title: {
      zh: '哈耶克发表《货币的非国家化》',
      en: 'Hayek publishes "Denationalisation of Money"'
    },
    description: {
      zh: '预言私人货币竞争的可能性，奠定比特币哲学基础',
      en: 'Prophesied private currency competition, laid philosophical foundation for Bitcoin'
    },
    category: 'theory',
    importance: 'high'
  },
  {
    year: 1982,
    date: '1982',
    chapterId: 1,
    era: 'genesis',
    title: {
      zh: '大卫·乔姆提出盲签名技术',
      en: 'David Chaum proposes blind signature'
    },
    description: {
      zh: '密码学货币的技术基础',
      en: 'Technical foundation of cryptographic currency'
    },
    category: 'technology',
    importance: 'high'
  },
  {
    year: 1990,
    date: '1990',
    chapterId: 1,
    era: 'genesis',
    title: {
      zh: 'DigiCash 成立',
      en: 'DigiCash founded'
    },
    description: {
      zh: '第一个数字货币公司，eCash问世',
      en: 'First digital currency company, eCash launched'
    },
    category: 'business',
    importance: 'medium'
  },
  {
    year: 1992,
    date: '1992',
    chapterId: 2,
    era: 'genesis',
    title: {
      zh: '密码朋克邮件列表创建',
      en: 'Cypherpunk mailing list created'
    },
    description: {
      zh: '密码学爱好者社区形成',
      en: 'Cryptography enthusiast community formed'
    },
    category: 'community',
    importance: 'high'
  },
  {
    year: 2008,
    date: '2008-10-31',
    chapterId: 3,
    era: 'genesis',
    title: {
      zh: '比特币白皮书发布',
      en: 'Bitcoin whitepaper published'
    },
    description: {
      zh: '中本聪发表《比特币：一种点对点的电子现金系统》',
      en: 'Satoshi Nakamoto publishes "Bitcoin: A Peer-to-Peer Electronic Cash System"'
    },
    category: 'milestone',
    importance: 'critical'
  },
  {
    year: 2009,
    date: '2009-01-03',
    chapterId: 3,
    era: 'genesis',
    labArtifactId: 'genesis-coinbase',
    title: {
      zh: '比特币创世区块',
      en: 'Bitcoin Genesis Block'
    },
    description: {
      zh: '第一个比特币区块被挖出，比特币网络正式启动',
      en: 'First Bitcoin block mined, Bitcoin network officially launched'
    },
    category: 'milestone',
    importance: 'critical',
    artifact: {
      kind: 'coinbase',
      blockHeight: 0,
      blockHash: '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f',
      txid: '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b',
      rawHex: '04ffff001d0104455468652054696d65732030332f4a616e2f32303039204368616e63656c6c6f72206f6e206272696e6b206f66207365636f6e64206261696c6f757420666f722062616e6b73',
      decodedMessage: 'The Times 03/Jan/2009 Chancellor on brink of second bailout for banks',
      fact: {
        zh: '中本聪将当天《泰晤士报》头版标题刻入 Coinbase 字节，既是时间戳，也是对银行救助体系的宣言。',
        en: 'Satoshi embedded The Times front-page headline inside the coinbase script as both a timestamp and a manifesto.'
      },
      explorerUrl: 'https://mempool.space/block/000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f'
    }
  },
  {
    year: 2009,
    date: '2009-01-12',
    chapterId: 4,
    era: 'first-steps',
    labArtifactId: 'block-170-hal-finney',
    title: {
      zh: '第一笔比特币交易',
      en: 'First Bitcoin transaction'
    },
    description: {
      zh: '中本聪向哈尔·芬尼发送10 BTC',
      en: 'Satoshi sends 10 BTC to Hal Finney'
    },
    category: 'milestone',
    importance: 'high',
    artifact: {
      kind: 'tx',
      blockHeight: 170,
      blockHash: '00000000d1145790a8694403d4063f323d499e655c83426834d4ce2f8dd4a2ee',
      txid: 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16',
      fact: {
        zh: '区块 #170 中的点对点转账：10 BTC 转给哈尔·芬尼，40 BTC 找零回中本聪地址。',
        en: 'Peer-to-peer transfer in Block #170: 10 BTC sent to Hal Finney with 40 BTC returned as change.'
      },
      explorerUrl: 'https://mempool.space/tx/f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16'
    }
  },
  {
    year: 2010,
    date: '2010-05-22',
    chapterId: 6,
    era: 'first-steps',
    labArtifactId: 'pizza-10000-btc',
    title: {
      zh: '比特币披萨日',
      en: 'Bitcoin Pizza Day'
    },
    description: {
      zh: '1万BTC购买两个披萨，首次现实世界交易',
      en: '10,000 BTC for two pizzas, first real-world transaction'
    },
    category: 'milestone',
    importance: 'high',
    artifact: {
      kind: 'tx',
      blockHeight: 57043,
      blockHash: '00000000152340ca42227603908689183edc47355204e7aca59383b0aaac1fd8',
      txid: 'a1075db55d416d3ca199f55b6084e2115b9345e16c5cf302fc80e9d5fbf5d48d',
      fact: {
        zh: '程序员 Laszlo Hanyecz 聚合多笔早期挖矿 UTXO 支付 10,000 BTC，为比特币确立了首次现实世界定价。',
        en: 'Laszlo Hanyecz consolidated early mining UTXOs to pay 10,000 BTC, establishing Bitcoin\'s first real-world price.'
      },
      explorerUrl: 'https://mempool.space/tx/a1075db55d416d3ca199f55b6084e2115b9345e16c5cf302fc80e9d5fbf5d48d'
    }
  },
  {
    year: 2010,
    date: '2010-07-18',
    chapterId: 10,
    era: 'first-steps',
    title: {
      zh: 'Mt.Gox 交易所成立',
      en: 'Mt.Gox exchange founded'
    },
    description: {
      zh: '早期最大的比特币交易所',
      en: 'Largest early Bitcoin exchange'
    },
    category: 'business',
    importance: 'high'
  },
  {
    year: 2010,
    date: '2010-12-12',
    chapterId: 8,
    era: 'first-steps',
    title: {
      zh: '中本聪最后一次出现',
      en: 'Satoshi\'s last appearance'
    },
    description: {
      zh: '在BitcoinTalk论坛发表最后一篇文章',
      en: 'Last post on BitcoinTalk forum'
    },
    category: 'milestone',
    importance: 'critical'
  },
  {
    year: 2011,
    date: '2011-02',
    chapterId: 11,
    era: 'rising-storm',
    title: {
      zh: '比特币价格首次达到1美元',
      en: 'Bitcoin reaches $1'
    },
    description: {
      zh: '市场认可的重要里程碑',
      en: 'Important milestone of market recognition'
    },
    category: 'price',
    importance: 'high'
  },
  {
    year: 2011,
    date: '2011-02',
    chapterId: 9,
    era: 'rising-storm',
    title: {
      zh: '丝绸之路上线',
      en: 'Silk Road launches'
    },
    description: {
      zh: '第一个大规模使用比特币的暗网市场',
      en: 'First darknet market to use Bitcoin at scale'
    },
    category: 'business',
    importance: 'medium'
  },
  {
    year: 2012,
    date: '2012-11-28',
    chapterId: 12,
    era: 'rising-storm',
    title: {
      zh: '第一次减半',
      en: 'First halving'
    },
    description: {
      zh: '区块奖励首次由 50 BTC 降至 25 BTC，代码稀缺性首次经受考验',
      en: 'Block subsidy drops from 50 to 25 BTC, proving programmatic scarcity in practice'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'block',
      blockHeight: 210000,
      blockHash: '000000000000048b95347e83192f69cf0366076336c639f9b7228e9ba171342e',
      fact: {
        zh: '由 SlushPool 挖出的里程碑区块，开启了每 210,000 个区块一次的四年供应周期。',
        en: 'Mined by SlushPool, inaugurating Bitcoin\'s four-year issuance schedule every 210,000 blocks.'
      },
      explorerUrl: 'https://mempool.space/block/000000000000048b95347e83192f69cf0366076336c639f9b7228e9ba171342e'
    }
  },
  {
    year: 2013,
    date: '2013-03',
    chapterId: 14,
    era: 'undercurrents',
    title: {
      zh: '塞浦路斯金融危机',
      en: 'Cyprus financial crisis'
    },
    description: {
      zh: '比特币作为避险资产受到关注',
      en: 'Bitcoin gains attention as safe-haven asset'
    },
    category: 'economic',
    importance: 'high'
  },
  {
    year: 2013,
    date: '2013-12',
    chapterId: 16,
    era: 'undercurrents',
    title: {
      zh: '中国禁止金融机构比特币交易',
      en: 'China bans Bitcoin trading for financial institutions'
    },
    description: {
      zh: '首次重大监管冲击',
      en: 'First major regulatory shock'
    },
    category: 'regulation',
    importance: 'high'
  },
  {
    year: 2014,
    date: '2014-02',
    chapterId: 17,
    era: 'undercurrents',
    title: {
      zh: 'Mt.Gox 破产',
      en: 'Mt.Gox bankruptcy'
    },
    description: {
      zh: '85万BTC丢失，行业重大危机',
      en: '850,000 BTC lost, major industry crisis'
    },
    category: 'crisis',
    importance: 'critical'
  },
  {
    year: 2016,
    date: '2016-07-09',
    chapterId: 20,
    era: 'undercurrents',
    title: {
      zh: '第二次减半',
      en: 'Second halving'
    },
    description: {
      zh: '区块奖励降至 12.5 BTC，扩容辩论进入白热化阶段',
      en: 'Block subsidy drops to 12.5 BTC as the blocksize war intensifies'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'block',
      blockHeight: 420000,
      blockHash: '000000000000000002cce816c0ab2c5c269cb081896b7dcb34b8422d6b74ffa1',
      fact: {
        zh: '包含 1,257 笔交易的减半区块，标志着比特币总供应量完成前四分之三的发行。',
        en: 'Containing 1,257 transactions, this halving block marked 75% of all 21 million BTC mined.'
      },
      explorerUrl: 'https://mempool.space/block/000000000000000002cce816c0ab2c5c269cb081896b7dcb34b8422d6b74ffa1'
    }
  },
  {
    year: 2017,
    date: '2017-08-01',
    chapterId: 21,
    era: 'civil-war',
    title: {
      zh: '比特币现金(BCH)分叉',
      en: 'Bitcoin Cash (BCH) fork'
    },
    description: {
      zh: '扩容之争导致硬分叉',
      en: 'Scaling debate leads to hard fork'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'block',
      blockHeight: 478558,
      blockHash: '0000000000000000011865af4122fe3b144e2cbeea86142e8ff2fb4107352d43',
      fact: {
        zh: 'BTC 与 BCH 共享的最后一个共同祖先区块；从下一区块起两条链永久分道扬镳。',
        en: 'The final common ancestor block shared by BTC and BCH before the two chains permanently diverged.'
      },
      explorerUrl: 'https://mempool.space/block/0000000000000000011865af4122fe3b144e2cbeea86142e8ff2fb4107352d43'
    }
  },
  {
    year: 2017,
    date: '2017-08-24',
    chapterId: 21,
    era: 'civil-war',
    labArtifactId: 'segwit-activation',
    title: {
      zh: '隔离见证(SegWit)激活',
      en: 'SegWit activation'
    },
    description: {
      zh: '修复交易延展性并为闪电网络铺平道路的里程碑软分叉',
      en: 'Landmark soft fork fixing transaction malleability and unlocking the Lightning Network'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'block',
      blockHeight: 481824,
      blockHash: '0000000000000000001c8018d9cb3b742ef25114f27563e3fc4a1902167f9893',
      fact: {
        zh: '社区用户软分叉（UASF）推动下的协议胜利，首次将见证数据与交易签名结构解耦。',
        en: 'A protocol victory driven by community nodes (UASF), decoupling witness signatures from txids.'
      },
      explorerUrl: 'https://mempool.space/block/0000000000000000001c8018d9cb3b742ef25114f27563e3fc4a1902167f9893'
    }
  },
  {
    year: 2017,
    date: '2017-12',
    chapterId: 22,
    era: 'civil-war',
    title: {
      zh: '比特币突破2万美元',
      en: 'Bitcoin breaks $20,000'
    },
    description: {
      zh: '牛市巅峰，全球关注',
      en: 'Bull market peak, global attention'
    },
    category: 'price',
    importance: 'critical'
  },
  {
    year: 2020,
    date: '2020-05-11',
    chapterId: 24,
    era: 'suit-revolution',
    title: {
      zh: '第三次减半',
      en: 'Third halving'
    },
    description: {
      zh: '区块奖励降至6.25 BTC',
      en: 'Block reward reduced to 6.25 BTC'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'coinbase',
      blockHeight: 629999,
      blockHash: '0000000000000000000d656be18bb095db1b23bd797266b0ac3ba720b1962b1e',
      txid: 'aed3754889f65dff83504fd0a8b78e1b69fc22c5396c67df23b0e607bf4e0d67',
      rawHex: '03ef9c0952f09f909f4e5954696d65732030392f4170722f3230323020576974682024322e335420496e6a656374696f6e2c20466564277320506c616e2046617220457863656564732032303038205265736375652020144d696e6564200500ba5e4800',
      decodedMessage: 'NYTimes 09/Apr/2020 With $2.3T Injection, Fed\'s Plan Far Exceeds 2008 Rescue',
      fact: {
        zh: '减半前夕最后一个 12.5 BTC 区块（#629,999）由鱼池刻入《纽约时报》美联储 2.3 万亿救市标题，跨越十一年隔空致敬创世区块。',
        en: 'In the final 12.5 BTC block (#629,999) right before halving #630,000, f2pool inscribed a NYTimes Fed-stimulus headline echoing Satoshi\'s Genesis Block.'
      },
      explorerUrl: 'https://mempool.space/block/0000000000000000000d656be18bb095db1b23bd797266b0ac3ba720b1962b1e'
    }
  },
  {
    year: 2020,
    date: '2020-08',
    chapterId: 25,
    era: 'suit-revolution',
    title: {
      zh: 'MicroStrategy 购入比特币',
      en: 'MicroStrategy buys Bitcoin'
    },
    description: {
      zh: '上市公司首次将比特币作为储备资产',
      en: 'First public company to adopt Bitcoin as treasury asset'
    },
    category: 'institutional',
    importance: 'critical'
  },
  {
    year: 2021,
    date: '2021-01-18',
    chapterId: 25,
    era: 'suit-revolution',
    labArtifactId: 'op-return-666666',
    title: {
      zh: '区块 #666,666 链上铭言',
      en: 'Block #666,666 OP_RETURN Message'
    },
    description: {
      zh: '匿名发送者以 OP_RETURN 永久刻下《罗马书》第 12 章 21 节名言',
      en: 'An anonymous sender permanently inscribed Romans 12:21 via OP_RETURN in Block #666,666'
    },
    category: 'community',
    importance: 'medium',
    artifact: {
      kind: 'tx',
      blockHeight: 666666,
      blockHash: '0000000000000000000b7b8574bc6fd285825ec2dbcbeca149121fc05b0c828c',
      txid: '057954bb28527ff9c7701c6fd2b7f770163718ded09745da56cc95e7606afe99',
      rawHex: '6a46446f206e6f74206265206f766572636f6d65206279206576696c2c20627574206f766572636f6d65206576696c207769746820676f6f64202d20526f6d616e732031323a3231',
      decodedMessage: 'Do not be overcome by evil, but overcome evil with good - Romans 12:21',
      fact: {
        zh: '该交易通过 0 聪 OP_RETURN 输出永久写入 70 字节 UTF-8 文本，成为比特币链上文化最著名的留言之一。',
        en: 'Using a 0-satoshi OP_RETURN output, this transaction etched 70 UTF-8 bytes into Block #666,666, becoming iconic Bitcoin lore.'
      },
      explorerUrl: 'https://mempool.space/tx/057954bb28527ff9c7701c6fd2b7f770163718ded09745da56cc95e7606afe99'
    }
  },
  {
    year: 2021,
    date: '2021-02',
    chapterId: 25,
    era: 'suit-revolution',
    title: {
      zh: '特斯拉购入15亿美元比特币',
      en: 'Tesla buys $1.5B Bitcoin'
    },
    description: {
      zh: '大型科技公司入场',
      en: 'Major tech company enters'
    },
    category: 'institutional',
    importance: 'critical'
  },
  {
    year: 2021,
    date: '2021-09-07',
    chapterId: 28,
    era: 'future-promise',
    title: {
      zh: '萨尔瓦多采用比特币为法币',
      en: 'El Salvador adopts Bitcoin as legal tender'
    },
    description: {
      zh: '全球首个比特币法币化国家',
      en: 'World\'s first Bitcoin legal tender country'
    },
    category: 'regulation',
    importance: 'critical'
  },
  {
    year: 2021,
    date: '2021-11',
    chapterId: 30,
    era: 'future-promise',
    title: {
      zh: '比特币突破6.9万美元',
      en: 'Bitcoin breaks $69,000'
    },
    description: {
      zh: '当轮牛市峰值，随后加密信用泡沫开启清算',
      en: '2021 bull-cycle peak before the crypto credit unwind'
    },
    category: 'price',
    importance: 'high'
  },
  {
    year: 2021,
    date: '2021-11-14',
    chapterId: 32,
    era: 'future-promise',
    labArtifactId: 'taproot-schnorr',
    title: {
      zh: 'Taproot 升级激活',
      en: 'Taproot upgrade activates'
    },
    description: {
      zh: '引入 Schnorr 签名与 MAST 脚本树，为隐私、复杂合约与铭文生态奠定基础',
      en: 'Brings Schnorr signatures and MAST to mainnet, unlocking better privacy, smart contracts, and Ordinals'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'block',
      blockHeight: 709632,
      blockHash: '0000000000000000000687bca986194dc2c1f949318629b44bb54ec0a94d8244',
      fact: {
        zh: '比特币自 2017 年 SegWit 以来最重要的一次协议升级，引入 bc1p Taproot 地址格式。',
        en: 'Bitcoin\'s most significant protocol upgrade since SegWit, introducing bc1p Taproot addresses.'
      },
      explorerUrl: 'https://mempool.space/block/0000000000000000000687bca986194dc2c1f949318629b44bb54ec0a94d8244'
    }
  },
  {
    year: 2024,
    date: '2024-01-10',
    chapterId: 33,
    era: 'future-promise',
    title: {
      zh: '现货ETF获批',
      en: 'Spot ETF approved'
    },
    description: {
      zh: 'SEC批准比特币现货ETF，机构入场通道打开',
      en: 'SEC approves Bitcoin spot ETF, institutional gateway opens'
    },
    category: 'institutional',
    importance: 'critical'
  },
  {
    year: 2024,
    date: '2024-04-20',
    chapterId: 34,
    era: 'future-promise',
    labArtifactId: 'runes-ordinals-840000',
    title: {
      zh: '第四次减半',
      en: 'Fourth halving'
    },
    description: {
      zh: '区块奖励降至 3.125 BTC，比特币年化通胀率首次低于黄金，Runes 协议同步启动',
      en: 'Block subsidy drops to 3.125 BTC, pushing annualized issuance below gold as Runes launches'
    },
    category: 'technology',
    importance: 'high',
    artifact: {
      kind: 'block',
      blockHeight: 840000,
      blockHash: '0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5',
      fact: {
        zh: '由 ViaBTC 挖出的历史性减半区块，单块矿工手续费创下逾 37.6 BTC 纪录，并同步诞生了首枚用户符文 Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z。',
        en: 'Mined by ViaBTC, this historic halving block captured over 37.6 BTC in fees and etched Rune #1 (Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z).'
      },
      explorerUrl: 'https://mempool.space/block/0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5'
    }
  },
  {
    year: 2024,
    date: '2024-12',
    chapterId: 35,
    era: 'future-promise',
    title: {
      zh: '比特币突破10万美元',
      en: 'Bitcoin breaks $100,000'
    },
    description: {
      zh: '历史性价格里程碑',
      en: 'Historic price milestone'
    },
    category: 'price',
    importance: 'critical'
  }
];

// 时间轴类别
export const categories = {
  theory: { zh: '理论', en: 'Theory', color: '#8B7355' },
  technology: { zh: '技术', en: 'Technology', color: '#F7931A' },
  business: { zh: '商业', en: 'Business', color: '#FFD700' },
  community: { zh: '社区', en: 'Community', color: '#704214' },
  milestone: { zh: '里程碑', en: 'Milestone', color: '#B8860B' },
  price: { zh: '价格', en: 'Price', color: '#F7931A' },
  regulation: { zh: '监管', en: 'Regulation', color: '#8B4513' },
  crisis: { zh: '危机', en: 'Crisis', color: '#DC143C' },
  economic: { zh: '经济', en: 'Economic', color: '#DAA520' },
  institutional: { zh: '机构', en: 'Institutional', color: '#4169E1' }
};

// 重要性等级
export const importanceLevels = {
  critical: { zh: '关键', en: 'Critical', size: 'large' },
  high: { zh: '重要', en: 'High', size: 'medium' },
  medium: { zh: '一般', en: 'Medium', size: 'small' }
};

// 根据年份获取事件
export const getEventsByYear = (year) => {
  return timelineEvents.filter(event => event.year === year);
};

// 根据类别获取事件
export const getEventsByCategory = (category) => {
  return timelineEvents.filter(event => event.category === category);
};

// 根据历史时期获取事件
export const getEventsByEra = (era) => {
  return timelineEvents.filter(event => event.era === era);
};

// 获取年份范围
export const getYearRange = () => {
  const years = timelineEvents.map(e => e.year);
  return {
    min: Math.min(...years),
    max: Math.max(...years)
  };
};

// 获取包含可验证链上文物的历史事件
export const getArtifactEvents = () => {
  return timelineEvents.filter(event => Boolean(event.artifact));
};

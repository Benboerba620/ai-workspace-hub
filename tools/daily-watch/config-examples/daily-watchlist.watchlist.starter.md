# Daily Watchlist（入门股票池）

> 这是驱动日报的唯一执行股票池。一键安装时默认装这一份，方便第一次就看到日报长什么样；不想要哪只就删掉那一行，想加就照格式加一行。
>
> 数据从哪来：三个市场都不用 key。美股走 Nasdaq 公开行情，A 股和港股走东方财富公开行情；想要更稳定的正式接口，再按 `DATA-SOURCES.md` 配 Tushare。
> 公司名单和策略可视化（visual-stock）的 20 家典型公司一致，另加 6 只美股 AI 公司。`宁德时代` 一行挂了示例假设 H0，对应工作区里的宁德时代完整案例。

## A 股
| Ticker | Name | Market | Market Cap | Category | Tier | Hypothesis | Notes |
|---|---|---|---|---|---|---|---|
| 600519.SH | 贵州茅台 | CN | Large | 消费 | WARM |  | 高端白酒 |
| 000333.SZ | 美的集团 | CN | Large | 消费 | COLD |  | 家电出海 |
| 601088.SH | 中国神华 | CN | Large | 能源 | COLD |  | 煤炭，周期股 |
| 600900.SH | 长江电力 | CN | Large | 公用事业 | COLD |  | 水电，防守 |
| 300750.SZ | 宁德时代 | CN | Large | 新能源 | HOT | H0 | 示例案例：对二线电池厂的成本优势（删例子时把 H0 也清掉） |
| 002594.SZ | 比亚迪 | CN | Large | 新能源 | WARM |  | 整车加电池 |
| 600036.SH | 招商银行 | CN | Large | 金融 | COLD |  | 银行 |

## 港股
| Ticker | Name | Market | Market Cap | Category | Tier | Hypothesis | Notes |
|---|---|---|---|---|---|---|---|
| 00700.HK | 腾讯控股 | HK | Large | 互联网 | WARM |  | 游戏、广告、云 |
| 09988.HK | 阿里巴巴 | HK | Large | 互联网 | WARM |  | 电商、云 |
| 00883.HK | 中国海洋石油 | HK | Large | 能源 | COLD |  | 油价周期 |
| 01810.HK | 小米集团 | HK | Large | 消费电子 | WARM |  | 手机加汽车 |

## 美股
| Ticker | Name | Market | Market Cap | Category | Tier | Hypothesis | Notes |
|---|---|---|---|---|---|---|---|
| NVDA | NVIDIA | US | Large | AI 算力 | HOT |  | GPU，AI 投资的风向标 |
| MSFT | Microsoft | US | Large | AI 应用 | WARM |  | 云加 Copilot |
| GOOGL | Alphabet | US | Large | AI 应用 | WARM |  | 搜索、云、自研芯片 |
| AMZN | Amazon | US | Large | AI 算力 | WARM |  | AWS |
| META | Meta Platforms | US | Large | AI 应用 | COLD |  | 广告加开源模型 |
| TSM | TSMC | US | Large | AI 算力 | WARM |  | 先进制程代工（美股 ADR） |

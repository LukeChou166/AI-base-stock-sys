import os
import time

os.environ["NO_PROXY"] = "*"  # 绕过所有代理（包括 macOS 系统代理设置）
for k in ["http_proxy", "https_proxy", "all_proxy",
          "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"]:
    os.environ.pop(k, None)

import akshare as ak


def fetch_etf_daily(symbol: str, start_date: str, end_date: str, retries: int = 1):
    """ETF 日线数据：东财接口优先，触发反爬时自动降级到新浪接口"""
    for i in range(retries):
        try:
            # 东财：不复权，字段齐全（日期/开高低收/成交量等中文列）
            return ak.fund_etf_hist_em(symbol=symbol, period="daily",
                                       start_date=start_date, end_date=end_date)
        except Exception as e:
            print(f"[东财] 第{i + 1}次请求失败: {type(e).__name__}，{10 * (i + 1)}秒后重试...")
            time.sleep(10 * (i + 1))
    print("[降级] 东财接口被限流，改用新浪接口")
    # 新浪：sz/sh 前缀，date/open/high/low/close/volume 英文列
    prefix = "sh" if symbol.startswith(("5", "6")) else "sz"
    return ak.fund_etf_hist_sina(symbol=f"{prefix}{symbol}")


# ---------------------------------------------------------------------------
# 大A 各大指数点位 / 每日成交量 / 成交额数据采集
# ---------------------------------------------------------------------------

# 主要 A 股指数代码（akshare 口径：sh/sz/bj 前缀 + 6 位代码）
# 与 realtime_quote.py 的 INDEX_CODES 中 A 股部分对齐
MAJOR_INDEX_CODES = [
    ("sh000001", "上证综指"),
    ("sz399001", "深证成指"),
    ("sz399006", "创业板指"),
    ("sh000300", "沪深300"),
    ("sh000016", "上证50"),
    ("sh000688", "科创50"),
    ("bj899050", "北证50"),
]


def fetch_index_daily(symbol: str, retries: int = 1):
    """指数历史日线：东财优先（volume=成交量手, amount=成交额元，8000+条），降级腾讯（其 amount 实为成交量手，映射到 volume；成交额腾讯无数据置空）。"""
    for i in range(retries):
        try:
            return ak.stock_zh_index_daily_em(symbol=symbol)
        except Exception as e:
            print(f"[东财指数] {symbol} 第{i + 1}次请求失败: {type(e).__name__}，{10 * (i + 1)}秒后重试...")
            time.sleep(10 * (i + 1))
    print(f"[降级] 东财指数接口被限流，改用腾讯接口 {symbol}")
    df = ak.stock_zh_index_daily_tx(symbol=symbol)
    # 腾讯源 amount 列实为成交量(手)而非成交额：
    # 实测腾讯 amount(552842912) == 新浪实时"成交量"(552842912) == 东财 volume(552842912)
    # 故将 amount 映射到 volume；成交额(元)腾讯无数据，置 None
    if "amount" in df.columns:
        df = df.rename(columns={"amount": "volume"})
    if "volume" not in df.columns:
        df["volume"] = None
    df["amount"] = None
    # 列顺序与东财 em 保持一致：date,open,close,high,low,volume,amount
    df = df.reindex(columns=[c for c in ["date", "open", "close", "high", "low", "volume", "amount"] if c in df.columns])
    return df


def fetch_sse_daily(date_str: str, retries: int = 2):
    """沪市单日成交统计：上交所按板块（主板A/主板B/科创板/股票回购）拆分的成交金额/成交量/市盈率/换手率。"""
    for i in range(retries):
        try:
            return ak.stock_sse_deal_daily(date=date_str)
        except Exception as e:
            print(f"[沪市成交] {date_str} 第{i + 1}次请求失败: {type(e).__name__}，{5 * (i + 1)}秒后重试...")
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"沪市成交统计获取失败：{date_str}")


def fetch_szse_daily(date_str: str, retries: int = 2):
    """深市单日成交统计：深交所按证券类别（股票/基金/债券/期权）拆分的成交金额/总市值/流通市值。"""
    for i in range(retries):
        try:
            return ak.stock_szse_summary(date=date_str)
        except Exception as e:
            print(f"[深市成交] {date_str} 第{i + 1}次请求失败: {type(e).__name__}，{5 * (i + 1)}秒后重试...")
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"深市成交统计获取失败：{date_str}")


def fetch_index_spot(retries: int = 1):
    """主要指数实时点位：东财「沪深重要指数」优先（15+条主流指数，全量返回），降级新浪全量指数（按主要指数代码过滤）。"""
    want = {code for code, _ in MAJOR_INDEX_CODES}  # 带前缀，如 sh000001
    for i in range(retries):
        try:
            # 东财「沪深重要指数」仅 15+ 条且均为主流指数，直接全量返回
            return ak.stock_zh_index_spot_em(symbol="沪深重要指数")
        except Exception as e:
            print(f"[东财指数实时] 第{i + 1}次请求失败: {type(e).__name__}，{5 * (i + 1)}秒后重试...")
            time.sleep(5 * (i + 1))
    print("[降级] 东财指数实时接口被限流，改用新浪接口（过滤主要指数）")
    df = ak.stock_zh_index_spot_sina()
    # 新浪列：代码（带 sh/sz/bj 前缀）/名称/最新价/涨跌额/涨跌幅/昨收/今开/最高/最低/成交量/成交额
    return df[df["代码"].isin(want)].reset_index(drop=True)


def fetch_market_fund_flow(retries: int = 1):
    """市场资金流：主力/超大单/大单/中单/小单净流入净额与净占比，近 120 天历史。"""
    for i in range(retries):
        try:
            return ak.stock_market_fund_flow()
        except Exception as e:
            print(f"[市场资金流] 第{i + 1}次请求失败: {type(e).__name__}，{5 * (i + 1)}秒后重试...")
            time.sleep(5 * (i + 1))
    raise RuntimeError("市场资金流获取失败")


def fetch_market_volume(date_str: str):
    """沪深两市合并的市场总成交统计：沪市+深市成交金额/量汇总，并计算市场合计。

    单位说明：沪市 stock_sse_deal_daily 成交金额为亿元、成交量为亿股；
              深市 stock_szse_summary 成交金额为元（无成交量列）。统一换算后合计。
    """
    import pandas as pd

    sse = fetch_sse_daily(date_str)    # 沪市：单日情况为行索引，板块为列
    szse = fetch_szse_daily(date_str)  # 深市：证券类别为行，含成交金额/市值

    def _sse_val(metric, col="股票"):
        row = sse[sse["单日情况"] == metric]
        if row.empty:
            return None
        try:
            f = float(row[col].iloc[0])
            return f if f == f else None  # 排除 NaN
        except (TypeError, ValueError):
            return None

    def _szse_val(sector, col="成交金额"):
        row = szse[szse["证券类别"] == sector]
        if row.empty:
            return None
        try:
            f = float(row[col].iloc[0])
            return f if f == f else None
        except (TypeError, ValueError):
            return None

    sse_amount_yi = _sse_val("成交金额")    # 沪市股票成交金额（亿元）
    sse_vol_yi = _sse_val("成交量")        # 沪市股票成交量（亿股）
    sse_pe = _sse_val("平均市盈率")
    sse_turnover = _sse_val("换手率")

    szse_amount_yuan = _szse_val("股票")   # 深市股票成交金额（元）
    szse_amount_yi = szse_amount_yuan / 1e8 if szse_amount_yuan is not None else None

    # 市场合计：成交额两市都有；成交量仅沪市有（深市暂无直接日成交量接口）
    total_amount_yi = None
    if sse_amount_yi is not None or szse_amount_yi is not None:
        total_amount_yi = (sse_amount_yi or 0) + (szse_amount_yi or 0)
    total_amount_yuan = None
    if total_amount_yi is not None:
        total_amount_yuan = (sse_amount_yi or 0) * 1e8 + (szse_amount_yuan or 0)

    rows = [
        ("成交金额(亿元)", sse_amount_yi, szse_amount_yi, total_amount_yi, "沪市单位亿元，深市由元换算"),
        ("成交金额(元)", sse_amount_yi * 1e8 if sse_amount_yi is not None else None, szse_amount_yuan, total_amount_yuan, ""),
        ("成交量(亿股)", sse_vol_yi, None, sse_vol_yi, "深市暂无直接日成交量接口，合计仅含沪市"),
        ("成交量(股)", sse_vol_yi * 1e8 if sse_vol_yi is not None else None, None, sse_vol_yi * 1e8 if sse_vol_yi is not None else None, ""),
        ("平均市盈率", sse_pe, None, None, "仅沪市"),
        ("换手率(%)", sse_turnover, None, None, "仅沪市"),
    ]
    return pd.DataFrame(rows, columns=["指标", "沪市", "深市", "市场合计", "备注"])


def _today_str() -> str:
    from datetime import datetime
    return datetime.now().strftime("%Y%m%d")


def main(argv=None):
    """CLI 入口：按 --mode 选择抓取模块并落盘 CSV。

    模式：
      index-daily    各大指数历史日线（点位+成交量+成交额）
      sse-daily      沪市单日成交统计（--date 指定日期）
      szse-daily     深市单日成交统计（--date 指定日期）
      market-volume  沪深两市合并的市场总成交统计（含市场合计）
      index-spot     主要指数实时点位快照
      fund-flow      市场资金流历史（120天）
      etf            ETF 日线示例（159740 恒生科技ETF）
      all            依次执行以上所有（除 etf 外）
    """
    import argparse

    parser = argparse.ArgumentParser(description="akshare 大A指数点位与成交量数据采集")
    parser.add_argument(
        "--mode", default="index-daily",
        choices=["index-daily", "sse-daily", "szse-daily", "market-volume", "index-spot", "fund-flow", "etf", "all"],
        help="抓取模式，默认 index-daily",
    )
    parser.add_argument("--date", default=None, help="成交统计日期 YYYYMMDD，默认今天")
    parser.add_argument("--symbols", default=None, help="指数代码列表（逗号分隔），覆盖默认 MAJOR_INDEX_CODES")
    parser.add_argument("--outdir", default=None, help="CSV 输出目录，默认脚本所在目录")
    parser.add_argument("--start", default="20100101", help="ETF 日线起始日期（仅 etf 模式）")
    parser.add_argument("--end", default=None, help="ETF 日线结束日期，默认今天")
    args = parser.parse_args(argv)

    outdir = args.outdir or os.path.dirname(os.path.abspath(__file__))
    os.makedirs(outdir, exist_ok=True)
    today = args.date or _today_str()
    end = args.end or _today_str()

    def _save(df, name):
        path = os.path.join(outdir, name)
        df.to_csv(path, index=False)
        print(f"[落盘] {path}  shape={df.shape}")

    if args.symbols:
        codes = [(c.strip(), c.strip()) for c in args.symbols.split(",") if c.strip()]
    else:
        codes = list(MAJOR_INDEX_CODES)

    modes = (["index-daily", "sse-daily", "szse-daily", "market-volume", "index-spot", "fund-flow"]
             if args.mode == "all" else [args.mode])

    for m in modes:
        print(f"\n===== mode={m} =====")
        try:
            if m == "index-daily":
                for code, name in codes:
                    print(f"  抓取指数日线 {code} ({name}) ...")
                    df = fetch_index_daily(code)
                    _save(df, f"index_daily_{code}.csv")
            elif m == "sse-daily":
                df = fetch_sse_daily(today)
                _save(df, f"sse_deal_{today}.csv")
            elif m == "szse-daily":
                df = fetch_szse_daily(today)
                _save(df, f"szse_summary_{today}.csv")
            elif m == "market-volume":
                df = fetch_market_volume(today)
                _save(df, f"market_volume_{today}.csv")
            elif m == "index-spot":
                df = fetch_index_spot()
                _save(df, f"index_spot_{today}.csv")
            elif m == "fund-flow":
                df = fetch_market_fund_flow()
                _save(df, "market_fund_flow.csv")
            elif m == "etf":
                # 159740 恒生科技ETF（大成）日线示例
                df = fetch_etf_daily("159740", args.start, end)
                _save(df, "159740_daily_ohlc.csv")
        except Exception as e:
            print(f"[错误] mode={m} 失败: {type(e).__name__}: {e}")

    return 0


if __name__ == "__main__":
    main()

# backtest-it-yourself
Free tool that backtests simple trading strategies with realistic costs. Education only, not investment advice.
# Backtest It Yourself

Live: https://chamoisss.github.io/backtest-it-yourself/

A free, in-browser tool that backtests simple trading strategies (SMA crossover, momentum, mean reversion) on real daily prices, with and without trading costs.

- Walk-forward testing: settings chosen on 3 years of data, tested on the next 6 months
- Signals use only past data; trades fill at the next open
- Verdicts measure edge after removing market exposure, with a bootstrap range
- Engine validated: random data gives about 1% false positives, planted trends are found

Limits: daily bars, long or flat only, tickers that are big today (survivorship bias), cost inputs are estimates.
Education only. Not investment advice.

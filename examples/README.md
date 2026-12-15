# Examples

Two videos made from public data. Each caption is listed with where it comes from.

The CSV files in `data/` were made by [`scripts/example-data.py`](../scripts/example-data.py) from files ERCOT publishes without an account; the script has the links. ERCOT runs the grid that carries about 90% of the electric load in Texas (report below, p. 23). Its numbers are averages over an hour or a quarter of one, so each is placed at the middle of its interval. Between two of them the line, and the number on screen, run straight.

## blackout

`blackout.json`: the February 2021 winter storm. Hourly load, `data/blackout-2021.csv`.

| on screen | source |
|---|---|
| It gets cold in Texas. People turn up the heat. | Report, p. 96 of the PDF: colder weather spreading into southern Texas, and heating demand raising load |
| A new winter record for the Texas grid. | Report, p. 14: "an all-time winter peak record". The report gives 69,871 MW at 8 pm; the hourly average in ERCOT's load archive is 69,692 MW, which is the 69.7 shown. It has been passed since |
| Power plants fail in the cold. The grid operator starts cutting power. | Report, p. 15: first 1,000 MW of load shed ordered at 1:20 am on February 15, which is where the caption is pinned. P. 16: freezing caused 44.2% of outages, fuel problems 31.4% |
| More than 4.5 million people lose power, some for four days. | Report, p. 10 |
| More than a third of the power, gone in a day. | The data: 69.7 GW in the hour from 7 pm on Sunday, 44.3 GW 24 hours later, 36% less |
| Texas counted 246 deaths from the storm. | Texas Department of State Health Services, final count |

- Report: FERC, NERC and Regional Entity Staff, [The February 2021 Cold Weather Outages in Texas and the South Central United States](https://nerc.com/pa/rrm/ea/Documents/February_2021_Cold_Weather_Report.pdf), November 2021.
- Deaths: Texas DSHS, [February 2021 Winter Storm-Related Deaths](https://www.dshs.texas.gov/sites/default/files/news/updates/SMOC_FebWinterStorm_MortalitySurvReport_12-30-21.pdf), December 2021, p. 2. The earlier FERC and NERC report says at least 210.

The line shows power delivered. How much people would have used is higher, and unknown.

## eclipse

`eclipse.json`: the total solar eclipse of April 8, 2024. Solar power every 15 minutes, `data/eclipse-2024.csv`.

| on screen | source |
|---|---|
| Most days, solar power rises and sets with the sun. | The data for April 7 |
| The next day starts the same way. | The data |
| Then the Moon moves in front of the Sun. | [EIA](https://www.eia.gov/todayinenergy/detail.php?id=61824): solar output in ERCOT began to fall at 12:20 pm. [NASA](https://science.nasa.gov/eclipses/future-eclipses/eclipse-2024/where-when/): in Dallas the partial eclipse began at 12:23 pm and totality at 1:40 pm |
| 92% of it, gone in 75 minutes. | The data: 13.63 GW at 12:22 pm, 1.03 GW at 1:37 pm |
| 75 minutes later, it’s back. | The data: 13.71 GW at 2:52 pm |
| That bite is the Moon. | The data for both days |

Output on April 8 was also lower than on April 7 for the rest of the afternoon, after the eclipse had passed.

`test/examples.test.ts` checks the numbers against the data files.

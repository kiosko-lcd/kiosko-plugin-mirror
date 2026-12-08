### Days without and upkeep: taps, and what is kept

*Days without* counts calendar days from its last reset. Where taps reach
(a touch screen, or **Tap** in the editor), the first tap asks and the
second resets it; for a few seconds after, a third tap undoes the reset. A
counter that has never started starts with one tap. The run that ends
becomes the record if it is the longest. On a screen without touch, set the
day it began in its options instead: the later of that day and the last
reset counts.

*Upkeep* shows the chores late, never done, or due within the days you
choose (7 by default), and nothing otherwise, so a tile with other widgets
passes its turn when nothing is due. Each chore has its words, how often
(a number of days, weeks, months or years) and, optionally, when it was
last done; one never done shows as due. A tap on a chore asks "done?", a second
tap on it marks it done today, and a third, a moment after, undoes it. A
month after 31 January is the last day of February. The *Last done* date in
the options does for a screen without touch.

What was reset or done when is kept in one small file of the plugin's data
folder (`marks.json`), the same for every screen, and read again at once
when a tap changes it: counters and chores with the same words share it.
Nothing goes over the network and nothing runs between taps.

### Traffic map: colours and the TomTom key

Green is traffic near free-flow speed, amber slower traffic and red severe
congestion; roads without colour don't necessarily mean clear traffic, as
coverage varies by road.

Create a [TomTom developer account](https://my.tomtom.com/), obtain an API key
with access to Map Display and Traffic, and enter it in the widget options.
TomTom offers a [free tier](https://docs.tomtom.com/pricing); check current
limits and terms. Every refresh requests several map and traffic tiles, so
more widgets or faster refresh intervals increase usage. The default refresh
is every 10 minutes.

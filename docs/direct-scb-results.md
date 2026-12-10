# Directly published survey results
The common result is the directly published SCB upper-category share and its own published uncertainty. Missing values and source status are retained; complements are not computed. All years are rebuilt, so historical rankings/medians may change where previously derived values are removed. A failed refresh does not deploy. The normal publication workflow rebuilds from the latest validated public raw archive rather than redeploying an obsolete derived site archive.

Scheduled refresh: Mondays 07:25 UTC (08:25 CET, 09:25 CEST). The clock time does not guarantee SCB availability. If some continuing tables have the new year but others do not, fail closed for review on incremental refresh. A full historical re-download remains a separate manually chosen operation.

Population on 31 December for an unfinished year is not available. The year remains usable for direct survey results; population-dependent comparisons are omitted until the population is available. The cache and output explicitly record pending years. No substitution by a different year's population.

Existing seven interim report results remain unchanged until official data are present. No new interim values. Removing the obsolete interim constant permanently after the official release is a separate step. No non-public data source is introduced.

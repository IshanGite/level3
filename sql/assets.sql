-- The asset directory behind search and completion, as of :day: a company that no
-- filing had named yet cannot be found.
SELECT kind, asset, arg_min(asset_name, (known_since, asset_name)) AS asset_name,
       min(known_since) AS first_public, max(as_of) AS last_as_of,
       count(DISTINCT holder) AS holders, count(*) AS claims
FROM visible(:day)
GROUP BY kind, asset
ORDER BY kind, asset;

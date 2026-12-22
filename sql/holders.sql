-- Directory of holders (lender groups and funds) with claims public by :day.
SELECT kind, holder, arg_min(holder_name, (known_since, holder_name)) AS holder_name,
       arg_max(grp, (known_since, grp)) FILTER (kind = 'share') AS family,
       count(DISTINCT asset) AS assets, count(*) AS claims, max(known_since) AS last_filed
FROM visible(:day)
WHERE kind <> 'bank'
GROUP BY kind, holder
ORDER BY claims DESC, holder;

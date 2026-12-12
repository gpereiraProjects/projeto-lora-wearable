import { useEffect, useState } from "react";
import { operatorListPage } from "../utils/operatorPresentation.js";

export function useOperatorList(records, { limit, text, scope = "" }) {
  const [filter, setFilter] = useState({ query: "", page: 1, scope });
  useEffect(() => {
    setFilter((current) => current.scope === scope ? current : { query: "", page: 1, scope });
  }, [scope]);
  const query = filter.scope === scope ? filter.query : "";
  const requestedPage = filter.scope === scope ? filter.page : 1;
  const result = operatorListPage(records, { query, page: requestedPage, limit }, text);
  return { ...result, query,
    setQuery: (value) => setFilter({ query: value, page: 1, scope }),
    setPage: (page) => setFilter({ query, page, scope }),
    reveal: (predicate) => {
      const index = records.findIndex(predicate);
      setFilter({ query: "", page: index < 0 ? 1 : Math.floor(index / limit) + 1, scope });
    },
  };
}

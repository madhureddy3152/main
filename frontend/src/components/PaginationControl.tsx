import { 
  ChevronLeft, 
  ChevronRight 
} from "lucide-react";

interface PaginationControlProps {
  currentPage: number;
  totalPages?: number;
  totalCount?: number;
  totalItems?: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
}

export function PaginationControl({
  currentPage,
  totalPages,
  totalCount,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  itemLabel = "records"
}: PaginationControlProps) {
  const count = Number.isFinite(Number(totalCount))
    ? Number(totalCount)
    : Number.isFinite(Number(totalItems))
      ? Number(totalItems)
      : 0;
  const safePageSize = Number.isFinite(Number(pageSize)) && Number(pageSize) > 0 ? Number(pageSize) : 10;
  const pagesCount = Math.max(1, Number.isFinite(Number(totalPages)) ? Number(totalPages) : (Math.ceil(count / safePageSize) || 1));
  const safeCurrentPage = Math.max(1, Math.min(Number.isFinite(Number(currentPage)) ? Number(currentPage) : 1, pagesCount));

  if (count <= 0) return null;

  const startIndex = Math.min((safeCurrentPage - 1) * safePageSize + 1, count);
  const endIndex = Math.min(safeCurrentPage * safePageSize, count);

  // Generate page numbers with ellipsis (e.g. 1 2 3 ... 13)
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const maxVisible = 5;

    if (pagesCount <= maxVisible + 2) {
      for (let i = 1; i <= pagesCount; i++) {
        pages.push(i);
      }
    } else {
      pages.push(1);

      let start = Math.max(2, currentPage - 1);
      let end = Math.min(pagesCount - 1, currentPage + 1);

      if (currentPage <= 3) {
        end = 4;
      }
      if (currentPage >= pagesCount - 2) {
        start = pagesCount - 3;
      }

      if (start > 2) {
        pages.push("...");
      }

      for (let i = start; i <= end; i++) {
        pages.push(i);
      }

      if (end < pagesCount - 1) {
        pages.push("...");
      }

      pages.push(pagesCount);
    }

    return pages;
  };

  return (
    <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-4 text-[13px] font-semibold text-slate-600">
      {/* Record Summary */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-4">
        <span className="whitespace-nowrap">
          Showing <strong className="text-slate-900">{startIndex}–{endIndex}</strong> of{" "}
          <strong className="text-slate-900">{count}</strong> {itemLabel}
        </span>
        <span className="hidden sm:inline text-slate-300">|</span>
        <span className="hidden sm:inline font-mono font-bold text-slate-500">
          {count} Total
        </span>
      </div>

      {/* Controls Container */}
      <div className="flex items-center gap-4 flex-wrap justify-end">
        {/* Page Size Selector */}
        <div className="flex items-center gap-2">
          <span className="text-slate-500 whitespace-nowrap">Rows per page:</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[13px] font-bold text-slate-700 shadow-2xs focus:border-brand-500 focus:ring-brand-500 cursor-pointer"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        {/* Page Number Buttons */}
        <div className="flex items-center gap-1">
          {/* Previous Page */}
          <button
            type="button"
            disabled={currentPage === 1}
            onClick={() => onPageChange(currentPage - 1)}
            title="Previous Page"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition flex items-center gap-1 px-2.5 text-[13px] font-bold"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden md:inline">Previous</span>
          </button>

          {/* Page Numbers */}
          <div className="flex items-center gap-1 px-1">
            {getPageNumbers().map((p, idx) => (
              typeof p === "number" ? (
                <button
                  key={p}
                  type="button"
                  onClick={() => onPageChange(p)}
                  className={`min-w-[28px] h-7 rounded-lg text-[13px] font-extrabold transition cursor-pointer ${
                    currentPage === p
                      ? "bg-brand-600 text-white shadow-xs"
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {p}
                </button>
              ) : (
                <span key={`ellipsis-${idx}`} className="px-1 text-slate-400 font-bold">
                  ...
                </span>
              )
            ))}
          </div>

          {/* Next Page */}
          <button
            type="button"
            disabled={currentPage >= pagesCount}
            onClick={() => onPageChange(currentPage + 1)}
            title="Next Page"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition flex items-center gap-1 px-2.5 text-[13px] font-bold"
          >
            <span className="hidden md:inline">Next</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

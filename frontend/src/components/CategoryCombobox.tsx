import React, { useState, useRef, useEffect, useMemo } from "react";
import { Search, ChevronDown, Check, X, FolderTree } from "lucide-react";

export interface CategoryOption {
  id: string;
  name: string;
  code?: string;
  is_active?: boolean;
}

interface CategoryComboboxProps {
  id?: string;
  value?: string; // Selected category ID
  onChange: (categoryId: string, categoryName: string) => void;
  categories?: CategoryOption[];
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  error?: boolean;
}

export function CategoryCombobox({
  id = "category-combobox",
  value = "",
  onChange,
  categories = [],
  disabled = false,
  required = false,
  placeholder = "Search category...",
  className = "",
  error = false,
}: CategoryComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Selected category object
  const selectedCategory = useMemo(() => {
    return categories.find((c) => c.id === value) || null;
  }, [categories, value]);

  // Filter and deduplicate active categories
  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const seenNames = new Set<string>();
    const list: CategoryOption[] = [];

    for (const cat of categories) {
      if (cat.is_active === false) continue;
      const normalized = cat.name.trim().toLowerCase();
      if (seenNames.has(normalized)) continue;
      seenNames.add(normalized);

      if (!q || normalized.includes(q)) {
        list.push(cat);
      }
    }

    return list;
  }, [categories, searchQuery]);

  // Cap rendering window to 100 items for 1000+ category performance
  const displayCategories = useMemo(() => {
    return filteredCategories.slice(0, 100);
  }, [filteredCategories]);

  // Keep highlighted index in bounds
  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, isOpen]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchQuery("");
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Scroll highlighted item into view
  useEffect(() => {
    if (isOpen && listRef.current) {
      const items = listRef.current.querySelectorAll("li");
      const targetItem = items[highlightedIndex];
      if (targetItem) {
        targetItem.scrollIntoView({ block: "nearest" });
      }
    }
  }, [highlightedIndex, isOpen]);

  const handleSelect = (cat: CategoryOption) => {
    onChange(cat.id, cat.name);
    setSearchQuery("");
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange("", "");
    setSearchQuery("");
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev < displayCategories.length - 1 ? prev + 1 : 0
        );
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev > 0 ? prev - 1 : displayCategories.length - 1
        );
        break;
      case "Enter":
        e.preventDefault();
        if (displayCategories[highlightedIndex]) {
          handleSelect(displayCategories[highlightedIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setIsOpen(false);
        setSearchQuery("");
        break;
      case "Tab":
        setIsOpen(false);
        setSearchQuery("");
        break;
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full ${className}`}
      data-testid="category-combobox-container"
    >
      {/* Hidden input to satisfy native form validation if required */}
      <input
        type="text"
        id={id}
        name="category_id_required"
        value={value}
        required={required}
        readOnly
        tabIndex={-1}
        className="sr-only"
        aria-hidden="true"
      />

      {/* Combobox Trigger / Search Input */}
      <div
        onClick={() => {
          if (!disabled) {
            setIsOpen(true);
            inputRef.current?.focus();
          }
        }}
        className={`relative flex items-center w-full h-8.5 rounded-lg border px-2.5 text-xs shadow-2xs transition cursor-pointer select-none ${
          disabled
            ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed"
            : error
            ? "border-red-500 bg-red-50 text-slate-800 ring-2 ring-red-500/20"
            : isOpen
            ? "border-[#1B45A8] bg-white ring-2 ring-[#1B45A8]/15"
            : "border-slate-300 bg-white hover:border-slate-400 text-slate-800"
        }`}
      >
        <Search className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />

        {isOpen ? (
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={selectedCategory ? selectedCategory.name : placeholder}
            disabled={disabled}
            className="w-full bg-transparent border-none outline-none text-xs text-slate-800 placeholder-slate-400 p-0"
            autoFocus
          />
        ) : (
          <div
            className="flex-1 truncate pr-1"
            title={selectedCategory ? selectedCategory.name : ""}
          >
            {selectedCategory ? (
              <span className="text-slate-800 font-medium truncate block max-w-[400px]">
                {selectedCategory.name}
              </span>
            ) : (
              <span className="text-slate-400 font-normal">{placeholder}</span>
            )}
          </div>
        )}

        {/* Clear & Dropdown Chevron Icons */}
        <div className="flex items-center gap-1 shrink-0 ml-1">
          {value && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="p-0.5 text-slate-400 hover:text-slate-600 rounded transition cursor-pointer"
              title="Clear category"
              aria-label="Clear category"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
              isOpen ? "rotate-180 text-[#1B45A8]" : ""
            }`}
          />
        </div>
      </div>

      {/* Dropdown Menu */}
      {isOpen && !disabled && (
        <div
          className="absolute z-50 left-0 right-0 mt-1 max-w-[450px] w-full min-w-[320px] bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          style={{ maxHeight: "360px" }}
        >
          {displayCategories.length > 0 ? (
            <ul
              ref={listRef}
              role="listbox"
              className="max-h-[320px] overflow-y-auto py-1.5 focus:outline-none scrollbar-thin scrollbar-thumb-slate-200"
            >
              {displayCategories.map((cat, index) => {
                const isSelected = cat.id === value;
                const isHighlighted = index === highlightedIndex;

                return (
                  <li
                    key={cat.id}
                    role="option"
                    aria-selected={isSelected}
                    title={cat.name} // Full up to 100-character name in hover tooltip
                    onClick={() => handleSelect(cat)}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    className={`group flex items-center justify-between px-3 py-2 text-xs cursor-pointer transition select-none ${
                      isHighlighted
                        ? "bg-[#1B45A8]/10 text-[#1B45A8] font-semibold"
                        : isSelected
                        ? "bg-slate-50 text-slate-900 font-medium"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1 pr-2">
                      <FolderTree
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isSelected || isHighlighted
                            ? "text-[#1B45A8]"
                            : "text-slate-400 group-hover:text-slate-500"
                        }`}
                      />
                      {/* Truncated text with CSS ellipsis; max-width ensures 40-50 chars approx */}
                      <span className="truncate max-w-[340px] block" title={cat.name}>
                        {cat.name}
                      </span>
                    </div>

                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-[#1B45A8] shrink-0" />
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="py-6 px-4 text-center">
              <FolderTree className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-600">No categories found</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {searchQuery
                  ? `No active category matching "${searchQuery}"`
                  : "No categories currently available."}
              </p>
            </div>
          )}

          {/* Performance notice if results were capped */}
          {filteredCategories.length > 100 && (
            <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-500 font-medium text-center">
              Showing top 100 of {filteredCategories.length} categories. Type to refine search.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

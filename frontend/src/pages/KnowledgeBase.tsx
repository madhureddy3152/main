import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { 
  useKnowledgeArticles, 
  useCreateKnowledgeArticle, 
  useUpdateKnowledgeArticle, 
  useDeleteKnowledgeArticle,
  type KnowledgeArticle 
} from "../hooks/useKnowledgeBase";
import { useMemo } from "react";
import { useAuthStore } from "../store/authStore";
import { 
  Search, 
  ChevronRight, 
  X, 
  Plus, 
  Edit2, 
  Trash2 
} from "lucide-react";

import { PaginationControl } from "../components/PaginationControl";

export function KnowledgeBase() {
  const user = useAuthStore((s) => s.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryFromUrl = searchParams.get("category") || "All";
  const [selectedCategory, setSelectedCategory] = useState(categoryFromUrl);
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("search") || searchParams.get("q") || "");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedArticle, setSelectedArticle] = useState<KnowledgeArticle | null>(null);

  const { data: rawArticles, isLoading } = useKnowledgeArticles(searchQuery, selectedCategory);

  // Filter out any workarounds - Workarounds belong strictly in Problem Management & KEDB
  const articles = useMemo(() => {
    return (rawArticles || []).filter(
      (a) =>
        !a.category?.toLowerCase().includes("workaround") &&
        !a.title?.toLowerCase().startsWith("workaround:")
    );
  }, [rawArticles]);

  // Extract distinct Knowledge Base categories strictly from articles in this organization (excluding workarounds)
  const kbCategories = useMemo(() => {
    const set = new Set<string>();
    articles.forEach((a) => {
      const cat = a.category?.trim();
      if (cat && !cat.toLowerCase().includes("workaround")) {
        set.add(cat);
      }
    });
    return Array.from(set);
  }, [articles]);

  const filterCategories = ["All", ...kbCategories];

  // If a workaround category was selected, reset to All
  useEffect(() => {
    if (selectedCategory && selectedCategory.toLowerCase().includes("workaround")) {
      setSelectedCategory("All");
    }
  }, [selectedCategory]);

  const articleIdFromUrl = searchParams.get("article");
  useEffect(() => {
    if (articleIdFromUrl && articles && articles.length > 0) {
      const match = articles.find((a) => a.id === articleIdFromUrl);
      if (match) setSelectedArticle(match);
    }
  }, [articleIdFromUrl, articles]);

  useEffect(() => {
    const q = searchParams.get("search") || searchParams.get("q");
    if (q !== null && q !== searchQuery) {
      setSearchQuery(q);
    }
  }, [searchParams]);

  useEffect(() => {
    const cat = searchParams.get("category");
    if (cat && cat !== selectedCategory) {
      setSelectedCategory(cat);
      setPage(1);
    }
  }, [searchParams]);

  const handleCloseArticleModal = () => {
    setSelectedArticle(null);
    if (searchParams.get("article")) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("article");
      setSearchParams(newParams, { replace: true });
    }
  };
  const createArticle = useCreateKnowledgeArticle();
  const updateArticle = useUpdateKnowledgeArticle();
  const deleteArticle = useDeleteKnowledgeArticle();

  const allArticles = articles || [];
  const totalCount = allArticles.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedArticles = allArticles.slice((page - 1) * pageSize, page * pageSize);

  // Create Article State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [newContent, setNewContent] = useState("");

  // Edit Article State
  const [editingArticle, setEditingArticle] = useState<KnowledgeArticle | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editCustomCategory, setEditCustomCategory] = useState("");
  const [isEditCustomCategory, setIsEditCustomCategory] = useState(false);
  const [editContent, setEditContent] = useState("");

  const isAdminOrStaff = Boolean(
    user?.role &&
    ["admin", "customer_admin", "msp_admin", "manager", "msp_manager", "agent", "l1_agent", "l2_engineer", "l3_engineer", "engineer", "service_desk"].includes(user.role.toLowerCase().trim()) &&
    !["user", "end_user", "enduser", "employee"].includes(user.role.toLowerCase().trim())
  );

  const handleOpenCreate = () => {
    setNewTitle("");
    setNewCategory("");
    setIsCustomCategory(kbCategories.length === 0);
    setCustomCategory("");
    setNewContent("");
    setIsCreateOpen(true);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const finalCat = (isCustomCategory ? customCategory : newCategory).trim();

    if (!finalCat) {
      alert("Please select or enter a Knowledge Base category.");
      return;
    }

    if (finalCat.toLowerCase().includes("workaround")) {
      alert("Workarounds cannot be added to the Knowledge Base. Workarounds are strictly managed in Problem Management & KEDB.");
      return;
    }

    createArticle.mutate(
      { title: newTitle, category: finalCat, content: newContent, is_published: true, status: "Published", visibility: "public" } as any,
      {
        onSuccess: () => {
          setIsCreateOpen(false);
          setNewTitle("");
          setNewContent("");
          setIsCustomCategory(false);
          setCustomCategory("");
        },
      }
    );
  };

  const handleStartEdit = (article: KnowledgeArticle) => {
    setEditingArticle(article);
    setEditTitle(article.title);
    if (kbCategories.includes(article.category)) {
      setEditCategory(article.category);
      setIsEditCustomCategory(false);
      setEditCustomCategory("");
    } else {
      setEditCategory("__custom__");
      setIsEditCustomCategory(true);
      setEditCustomCategory(article.category || "");
    }
    setEditContent(article.content);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingArticle) return;
    const finalCat = (isEditCustomCategory ? editCustomCategory : editCategory).trim();

    if (!finalCat) {
      alert("Please select or enter a Knowledge Base category.");
      return;
    }

    if (finalCat.toLowerCase().includes("workaround")) {
      alert("Workarounds cannot be added to the Knowledge Base. Workarounds are strictly managed in Problem Management & KEDB.");
      return;
    }

    updateArticle.mutate(
      {
        id: editingArticle.id,
        updates: {
          title: editTitle,
          category: finalCat,
          content: editContent,
        },
      },
      {
        onSuccess: () => {
          if (selectedArticle?.id === editingArticle.id) {
            setSelectedArticle({
              ...selectedArticle,
              title: editTitle,
              category: finalCat,
              content: editContent,
            });
          }
          setEditingArticle(null);
        },
      }
    );
  };

  const handleDelete = async (articleId: string, articleTitle: string) => {
    if (confirm(`Are you sure you want to delete the article "${articleTitle}"?`)) {
      try {
        await deleteArticle.mutateAsync(articleId);
        if (selectedArticle?.id === articleId) {
          setSelectedArticle(null);
        }
      } catch (err) {
        console.error("Failed to delete article", err);
        alert("Failed to delete knowledge article.");
      }
    }
  };

  return (
    <div className="space-y-6 w-full pb-12">
      {/* 1. Standard Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            IT Knowledge Base
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1 font-medium">
            Search self-service solutions, VPN connection guides, software installation procedures, and IT policies.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isAdminOrStaff && (
            <button
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-4 py-2.5 text-xs font-extrabold text-white transition shadow-2xs cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Create Article
            </button>
          )}
        </div>
      </div>

      {/* 2. Search & Category Filters */}
      <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search KB articles by keyword..."
            className="w-full rounded-lg border border-slate-300 pl-10 pr-4 py-2 text-[13px] font-medium text-slate-900 placeholder-slate-400 bg-white focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-2xs"
          />
        </div>

        {/* Dedicated KB Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {filterCategories.map((cat) => (
            <button
              key={cat}
              onClick={() => {
                setSelectedCategory(cat);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-[13px] font-extrabold transition whitespace-nowrap cursor-pointer ${
                selectedCategory === cat
                  ? "bg-[#1B45A8] text-white shadow-2xs"
                  : "bg-white text-slate-700 hover:bg-slate-50 border border-slate-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Articles Grid */}
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {isLoading ? (
            <div className="col-span-3 p-12 text-center text-gray-500 font-semibold text-[13px]">Loading knowledge base...</div>
          ) : paginatedArticles.length === 0 ? (
            <div className="col-span-3 p-12 text-center text-gray-500 bg-white rounded-lg border border-gray-200 font-medium text-[13px]">
              No articles found matching category or query.
            </div>
          ) : (
            paginatedArticles.map((article) => (
              <div
                key={article.id}
                onClick={() => setSelectedArticle(article)}
                className="bg-white rounded-lg p-6 shadow-sm border border-gray-200 hover:border-[#CFE3F6] transition cursor-pointer flex flex-col justify-between group min-w-0 overflow-hidden"
              >
                <div className="min-w-0">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[12px] font-bold text-[#1B45A8] bg-[#EEF6FD] border border-[#CFE3F6] px-2.5 py-1 rounded-lg truncate max-w-[200px]">
                      {article.category}
                    </span>
                    {isAdminOrStaff && (
                      <div className="flex items-center gap-1 pl-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(article)}
                          title="Edit Article"
                          className="p-1 text-slate-400 hover:text-[#1B45A8] rounded-md hover:bg-slate-100 transition cursor-pointer"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(article.id, article.title)}
                          title="Delete Article"
                          className="p-1 text-slate-400 hover:text-red-600 rounded-md hover:bg-slate-100 transition cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <h3 className="font-bold text-gray-900 text-[15px] leading-snug hover:text-[#1B45A8] transition break-words min-w-0" title={article.title}>
                    {article.title}
                  </h3>
                  <p className="text-[13px] text-gray-500 mt-2 line-clamp-3 leading-relaxed break-words">
                    {article.content}
                  </p>
                </div>

                <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-end text-[13px] text-gray-500">
                  <span className="font-bold text-[#1B45A8] hover:text-[#153784] inline-flex items-center">
                    Read Article <ChevronRight className="h-4 w-4" />
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination Control Footer */}
        {totalPages > 1 && (
          <div className="bg-white rounded-lg border border-gray-200 px-4 py-2 shadow-2xs">
            <PaginationControl
              currentPage={page}
              totalPages={totalPages}
              pageSize={pageSize}
              totalCount={totalCount}
              onPageChange={(p) => setPage(p)}
              onPageSizeChange={(sz) => {
                setPageSize(sz);
                setPage(1);
              }}
              itemLabel="articles"
            />
          </div>
        )}
      </div>

      {/* Article Detail Modal */}
      {selectedArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={handleCloseArticleModal}>
          <div className="w-full max-w-2xl bg-white rounded-lg shadow-xl border border-gray-200 p-6 space-y-4 max-h-[85vh] overflow-y-auto min-w-0 overflow-x-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-gray-100 pb-3 gap-4">
              <div className="min-w-0 flex-1">
                <span className="text-xs font-bold text-[#1B45A8] bg-[#EEF6FD] border border-[#CFE3F6] px-2 py-0.5 rounded-lg inline-block max-w-full truncate">
                  {selectedArticle.category}
                </span>
                <h2 className="text-xl font-bold text-gray-900 mt-1 break-words">{selectedArticle.title}</h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isAdminOrStaff && (
                  <div className="flex items-center gap-1.5 mr-2">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(selectedArticle)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-[#1B45A8] bg-[#EEF6FD] rounded-lg border border-[#CFE3F6] hover:bg-[#CFE3F6] transition cursor-pointer"
                    >
                      <Edit2 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(selectedArticle.id, selectedArticle.title)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-red-700 bg-red-50 rounded-lg border border-red-200 hover:bg-red-100 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </div>
                )}
                <button onClick={handleCloseArticleModal} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed py-2 break-words">
              {selectedArticle.content}
            </div>
          </div>
        </div>
      )}

      {/* Create Article Modal */}
      {isAdminOrStaff && isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-white rounded-lg shadow-xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h2 className="text-[15px] font-bold text-gray-900">Create Knowledge Article</h2>
              <button onClick={() => setIsCreateOpen(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold text-gray-700">Article Title *</label>
                  <span className="text-[11px] font-semibold text-slate-400">{newTitle.length}/100</span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value.slice(0, 100))}
                  placeholder="e.g. How to Connect to Corporate Wi-Fi (max 100 chars)"
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-medium focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white break-words"
                />
              </div>

              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1">Knowledge Base Category *</label>
                {kbCategories.length === 0 ? (
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value.slice(0, 50))}
                    placeholder="Enter category name..."
                    className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-medium focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white"
                  />
                ) : (
                  <>
                    <select
                      value={isCustomCategory ? "__custom__" : newCategory}
                      onChange={(e) => {
                        if (e.target.value === "__custom__") {
                          setIsCustomCategory(true);
                        } else {
                          setIsCustomCategory(false);
                          setNewCategory(e.target.value);
                        }
                      }}
                      required
                      className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-bold focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white cursor-pointer"
                    >
                      <option value="" disabled>-- Select Knowledge Base Category --</option>
                      {kbCategories.map((catName) => (
                        <option key={catName} value={catName}>
                          {catName}
                        </option>
                      ))}
                      <option value="__custom__">+ Add Custom KB Category...</option>
                    </select>
                    {isCustomCategory && (
                      <input
                        type="text"
                        required
                        maxLength={50}
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value.slice(0, 50))}
                        placeholder="Enter custom KB category name..."
                        className="mt-2 w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-medium focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white"
                      />
                    )}
                  </>
                )}
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold text-gray-700">Article Content & Solution *</label>
                  <span className="text-[11px] font-semibold text-slate-400">{newContent.length}/500</span>
                </div>
                <textarea
                  rows={6}
                  required
                  maxLength={500}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value.slice(0, 500))}
                  placeholder="Provide step-by-step instructions..."
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="rounded-lg px-4 py-2 text-[13px] font-bold text-gray-600 hover:bg-gray-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createArticle.isPending}
                  className="rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-5 py-2 text-[13px] font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  {createArticle.isPending ? "Publishing..." : "Publish Article"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Article Modal */}
      {editingArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-white rounded-lg shadow-xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h2 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <Edit2 className="h-4 w-4 text-[#1B45A8]" /> Edit Knowledge Article
              </h2>
              <button onClick={() => setEditingArticle(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold text-gray-700">Article Title *</label>
                  <span className="text-[11px] font-semibold text-slate-400">{editTitle.length}/100</span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value.slice(0, 100))}
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-medium focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white break-words"
                />
              </div>

              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1">Knowledge Base Category *</label>
                <select
                  value={isEditCustomCategory ? "__custom__" : editCategory}
                  onChange={(e) => {
                    if (e.target.value === "__custom__") {
                      setIsEditCustomCategory(true);
                    } else {
                      setIsEditCustomCategory(false);
                      setEditCategory(e.target.value);
                    }
                  }}
                  required
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-bold focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white cursor-pointer"
                >
                  {kbCategories.map((catName) => (
                    <option key={catName} value={catName}>
                      {catName}
                    </option>
                  ))}
                  <option value="__custom__">+ Add Custom KB Category...</option>
                </select>
                {isEditCustomCategory && (
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={editCustomCategory}
                    onChange={(e) => setEditCustomCategory(e.target.value.slice(0, 50))}
                    placeholder="Enter custom KB category name..."
                    className="mt-2 w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] font-medium focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white"
                  />
                )}
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold text-gray-700">Article Content & Solution *</label>
                  <span className="text-[11px] font-semibold text-slate-400">{editContent.length}/500</span>
                </div>
                <textarea
                  rows={6}
                  required
                  maxLength={500}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value.slice(0, 500))}
                  placeholder="Provide step-by-step instructions..."
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] focus:border-[#1B45A8] focus:ring-[#1B45A8] bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingArticle(null)}
                  className="rounded-lg px-4 py-2 text-[13px] font-bold text-gray-600 hover:bg-gray-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateArticle.isPending}
                  className="rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-5 py-2 text-[13px] font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  {updateArticle.isPending ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

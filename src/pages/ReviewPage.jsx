import { useState, useEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import "../styles/ReviewPage.css";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const RETRY_DELAYS_MS = [1000, 2000, 3000];

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function createRequestId() {
    return globalThis.crypto?.randomUUID?.()
        || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getVisitorId() {
    const storageKey = "review-generator-visitor-id";
    try {
        const existing = localStorage.getItem(storageKey);
        if (existing) return existing;
        const created = createRequestId();
        localStorage.setItem(storageKey, created);
        return created;
    } catch {
        return createRequestId();
    }
}

async function fetchWithRetry(url, options = {}) {
    let lastError;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
        try {
            return await fetch(url, options);
        } catch (error) {
            if (error.name === "AbortError") throw error;
            lastError = error;
            if (attempt === RETRY_DELAYS_MS.length) break;
            await sleep(RETRY_DELAYS_MS[attempt]);
        }
    }
    throw lastError;
}

export default function ReviewPage() {
    const { username } = useParams();

    const [biz,         setBiz]         = useState(null);
    const [pageLoading, setPageLoading] = useState(true);
    const [pageError,   setPageError]   = useState("");

    const [rating,     setRating]     = useState(0);
    const [hovered,    setHovered]    = useState(0);
    const [experience, setExperience] = useState("");

    const [reviews,    setReviews]    = useState([]);
    const [activeIdx,  setActiveIdx]  = useState(0);   // visible card index
    const [selected,   setSelected]   = useState(null); // confirmed selection
    const [googleUrl,  setGoogleUrl]  = useState("");
    const [generating, setGenerating] = useState(false);
    const [genError,   setGenError]   = useState("");
    const [textCopied, setTextCopied] = useState(false);

    const scrollRef = useRef(null);
    const generateRequestRef = useRef(0);
    const abortControllerRef = useRef(null);

    useEffect(() => {
        fetchWithRetry(`${API_URL}/r/${username}`)
            .then(r => r.json())
            .then(data => {
                if (data.detail) throw new Error(data.detail);
                setBiz(data);
            })
            .catch(e => setPageError(e.message || "Business not found"))
            .finally(() => setPageLoading(false));
    }, [username]);

    async function handleGenerate(nextRating = rating, nextExperience = experience) {
        const safeRating = Number.isFinite(Number(nextRating)) ? Number(nextRating) : rating;
        const safeExperience = typeof nextExperience === "string" ? nextExperience : experience;
        if (!safeRating) { setGenError("Please select a star rating."); return; }
        if (safeExperience.trim().length < 10) {
            setGenError("Please describe your own experience in a short sentence.");
            return;
        }

        const requestId = generateRequestRef.current + 1;
        generateRequestRef.current = requestId;
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        setGenerating(true);
        setGenError("");
        setReviews([]);
        setSelected(null);
        setTextCopied(false);
        setActiveIdx(0);
        setGoogleUrl("");

        try {
            const requestIdHeader = createRequestId();
            const res = await fetchWithRetry(`${API_URL}/r/${username}/generate`, {
                method:  "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Review-Visitor": getVisitorId(),
                    "X-Review-Request-ID": requestIdHeader,
                },
                body:    JSON.stringify({ rating: safeRating, experience: safeExperience.trim() || null }),
                signal:  controller.signal,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.detail || "Failed to generate reviews");
            if (requestId !== generateRequestRef.current) return;
            setReviews(data.reviews);
            setGoogleUrl(data.google_review_url);
            // scroll to first card
            setTimeout(() => scrollToCard(0), 50);
        } catch (e) {
            if (e.name === "AbortError") return;
            setGenError(e.message);
        } finally {
            if (requestId === generateRequestRef.current) {
                setGenerating(false);
            }
        }
    }

    function handleStarSelect(nextRating) {
        setRating(nextRating);
        cancelGenerate();
        setReviews([]);
        if (experience.trim().length >= 10) handleGenerate(nextRating, experience);
    }

    function cancelGenerate() {
        generateRequestRef.current += 1;
        abortControllerRef.current?.abort();
        setGenerating(false);
    }

    function handleExperienceChange(value) {
        cancelGenerate();
        setExperience(value);
        setReviews([]);
        setSelected(null);
        setTextCopied(false);
    }

    function scrollToCard(idx) {
        const container = scrollRef.current;
        if (!container) return;
        const card = container.children[idx];
        if (!card) return;
        card.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
        setActiveIdx(idx);
    }

    function handleScroll() {
        const container = scrollRef.current;
        if (!container) return;
        const scrollLeft = container.scrollLeft;
        const cardWidth  = container.offsetWidth;
        const idx        = Math.round(scrollLeft / cardWidth);
        setActiveIdx(Math.max(0, Math.min(idx, reviews.length - 1)));
    }

    function copyReviewText(text) {
        if (!navigator.clipboard?.writeText) return;
        navigator.clipboard.writeText(text).catch(() => {});
    }

    function handleSelectCard(idx) {
        const reviewText = reviews[idx];
        if (!reviewText) return;

        setSelected(idx);
        setTextCopied(true);
        scrollToCard(idx);
        copyReviewText(reviewText);
    }

    function resetInput() {
        cancelGenerate();
        setRating(0);
        setExperience("");
        setReviews([]);
        setSelected(null);
        setTextCopied(false);
        setActiveIdx(0);
        setGoogleUrl("");
        setGenError("");
    }

    const displayRating = hovered || rating;

    if (pageLoading) return (
        <div className="review-page">
            <div className="review-page-card">
                <div className="review-page-state">Loading...</div>
            </div>
        </div>
    );

    if (pageError) return (
        <div className="review-page">
            <div className="review-page-card">
                <div className="review-page-state error">{pageError}</div>
            </div>
        </div>
    );

    return (
        <div className="review-page">
            <div className="bg-orbs" aria-hidden="true">
                <div className="orb orb-1" />
                <div className="orb orb-2" />
                <div className="orb orb-3" />
            </div>

            <div className="review-page-card">
                <div className="review-page-header">
                    <div className="review-page-brand">Inddig<span>Media</span></div>
                    <div className="review-page-tagline">Turn experiences into expert reviews</div>
                </div>

                <div className="review-page-body">
                    {/* Business info */}
                    <div className="review-biz-box">
                        <div className="review-biz-name">{biz.business_name}</div>
                        <div className="review-biz-hint">Select stars for professional ideas</div>
                    </div>

                    {/* Star rating */}
                    <div className="review-stars" role="group" aria-label="Star rating">
                        {[1, 2, 3, 4, 5].map(n => (
                            <button
                                key={n}
                                className={`review-star-btn${displayRating >= n ? (hovered ? " preview" : " active") : ""}`}
                                onClick={() => handleStarSelect(n)}
                                onMouseEnter={() => setHovered(n)}
                                onMouseLeave={() => setHovered(0)}
                                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                            >★</button>
                        ))}
                    </div>

                    {/* Experience input */}
                    <textarea
                        className="review-textarea"
                        placeholder="What happened during your visit? Share your own experience."
                        aria-label="Your experience"
                        value={experience}
                        onChange={e => handleExperienceChange(e.target.value)}
                        rows={3}
                    />

                    {genError && <div className="review-gen-error">{genError}</div>}

                    {/* Generate button */}
                    {!reviews.length && (
                        <button
                            className="review-btn-generate"
                            onClick={() => handleGenerate()}
                            disabled={!rating || experience.trim().length < 10 || generating}
                        >
                            {generating
                                ? <><span className="spinner" /> Generating 5 reviews…</>
                                : "Generate Reviews"
                            }
                        </button>
                    )}

                    {/* ── Carousel ─────────────────────────────────────────── */}
                    {reviews.length > 0 && (
                        <>
                            <div className="review-carousel-header">
                                <span className="review-carousel-label">
                                    Swipe to browse · tap to select
                                </span>
                                <span className="review-carousel-counter">
                                    {activeIdx + 1} / {reviews.length}
                                </span>
                            </div>

                            {/* Scrollable track */}
                            <div
                                className="review-carousel"
                                ref={scrollRef}
                                onScroll={handleScroll}
                            >
                                {reviews.map((text, idx) => (
                                    <div
                                        key={idx}
                                        className={`review-card ${selected === idx ? "review-card--selected" : ""}`}
                                        onClick={() => handleSelectCard(idx)}
                                    >
                                        <div className="review-card-inner">
                                            <div className="review-card-top">
                                                <span className="review-card-num">{idx + 1}</span>
                                                {selected === idx && (
                                                    <span className="review-card-badge">Selected ✓</span>
                                                )}
                                            </div>
                                            <p className="review-card-text">{text}</p>
                                            {selected !== idx && (
                                                <span className="review-card-tap-hint">This matches my experience</span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Dot indicators */}
                            <div className="review-dots">
                                {reviews.map((_, idx) => (
                                    <button
                                        key={idx}
                                        className={`review-dot ${idx === activeIdx ? "review-dot--active" : ""} ${idx === selected ? "review-dot--selected" : ""}`}
                                        onClick={() => scrollToCard(idx)}
                                        aria-label={`Review ${idx + 1}`}
                                    />
                                ))}
                            </div>

                            {/* Action buttons */}
                            <div className="review-actions">
                                {selected !== null && googleUrl ? (
                                    <a
                                        className="review-btn-open"
                                        href={googleUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        ⭐ Open Google Review
                                    </a>
                                ) : (
                                    <button className="review-btn-open review-btn-open--disabled" disabled>
                                        ⭐ Open Google Review
                                    </button>
                                )}

                                {textCopied && (
                                    <p className="review-copy-confirm">Text is Copied !</p>
                                )}

                                {selected === null && (
                                    <p className="review-select-hint">← Swipe and tap a review to select it</p>
                                )}

                                <button
                                    className="review-btn-regenerate"
                                    onClick={() => handleGenerate()}
                                    disabled={generating}
                                >
                                    {generating ? <><span className="spinner" /> Regenerating…</> : "↺ Generate New Set"}
                                </button>

                                <button className="review-btn-reset" onClick={resetInput}>
                                    Start Over
                                </button>
                            </div>
                        </>
                    )}
                </div>

                <div className="review-page-footer">
                    Professional Review Generation by Inddig Media
                </div>
            </div>
        </div>
    );
}

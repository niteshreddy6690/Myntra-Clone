import React, { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import Picker from "emoji-picker-react";

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 11;
  background: rgba(0, 0, 0, 0.6);
  display: grid;
  place-items: center;
  padding: 16px;
`;

const Dialog = styled.div`
  width: min(100%, 550px);
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  padding: 22px;
  box-sizing: border-box;
  background: white;
  color: #282c3f;
  text-align: left;

  h2 { margin: 0; font-size: 19px; }
  .heading { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
  .product { display: flex; gap: 14px; align-items: center; margin: 20px 0; }
  .product img { width: 58px; height: 77px; object-fit: cover; }
  .product p { margin: 4px 0; }
  fieldset { border: 0; padding: 0; margin: 0 0 18px; }
  legend, label { font-weight: 700; font-size: 14px; margin-bottom: 8px; }
  .stars { display: flex; gap: 4px; }
  button { cursor: pointer; font: inherit; }
  .star { border: 0; background: none; font-size: 28px; color: #a42649; min-width: 44px; min-height: 44px; padding: 0; }
  .close { border: 0; background: none; min-width: 44px; min-height: 44px; font-size: 26px; }
  .field { display: flex; flex-direction: column; margin-bottom: 16px; }
  textarea { min-height: 100px; padding: 10px; font: inherit; border: 1px solid #767676; resize: vertical; }
  .secondary { min-height: 44px; border: 1px solid #767676; background: white; color: #282c3f; padding: 8px 12px; }
  .submit { min-height: 44px; padding: 10px 24px; color: white; background: #ad1742; border: 0; font-weight: 700; }
  button:disabled { opacity: 0.6; cursor: not-allowed; }
  button:focus-visible, textarea:focus-visible, input:focus-visible { outline: 3px solid #282c3f; outline-offset: 2px; }
  .error { color: #9c1736; }
`;

const WriteReview = ({
  handleShowModal,
  product,
  productId,
  selectedStars,
  callAddReview,
  userComment,
}) => {
  const [comment, setComment] = useState(userComment || "");
  const [rating, setRating] = useState(selectedStars || 0);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflowY;
    document.body.style.overflowY = "hidden";
    dialogRef.current?.querySelector("button")?.focus();
    return () => {
      document.body.style.overflowY = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  const onKeyDown = (event) => {
    if (event.key === "Escape" && !saving) handleShowModal();
    if (event.key !== "Tab") return;
    const controls = dialogRef.current.querySelectorAll("button:not(:disabled), textarea, input:not(:disabled)");
    if (event.shiftKey && document.activeElement === controls[0]) {
      event.preventDefault();
      controls[controls.length - 1].focus();
    } else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) {
      event.preventDefault();
      controls[0].focus();
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!rating) {
      setError("Choose a rating before submitting.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await callAddReview(productId, rating, comment);
      handleShowModal();
    } catch (err) {
      setError(err.response?.data?.message || "Could not save your review. Please try again.");
      setSaving(false);
    }
  };

  const productImage = product.displayImages?.[0] || product.variants?.[0]?.images?.[0] || product.images?.[0];
  return (
    <Backdrop>
      <Dialog ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="write-review-title" onKeyDown={onKeyDown}>
        <form onSubmit={submit}>
          <div className="heading">
            <h2 id="write-review-title">Write a review</h2>
            <button type="button" className="close" aria-label="Close review" onClick={handleShowModal} disabled={saving}>&times;</button>
          </div>
          <div className="product">
            {productImage?.url && <img src={productImage.url} alt="" width="58" height="77" />}
            <div><strong>{product.brand}</strong><p>{product.description || product.name}</p></div>
          </div>
          <fieldset>
            <legend>Your rating</legend>
            <div className="stars" role="group" aria-label="Your rating">
              {[1, 2, 3, 4, 5].map((number) => (
                <button key={number} type="button" className="star" aria-label={`${number} star${number === 1 ? "" : "s"}`} aria-pressed={rating === number} onClick={() => setRating(number)}>
                  {number <= rating ? "\u2605" : "\u2606"}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="review-comment">Your review</label>
            <textarea id="review-comment" value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Tell us what you think about the product" />
          </div>
          <button type="button" className="secondary" onClick={() => setShowPicker(!showPicker)} aria-expanded={showPicker}>Add emoji</button>
          {showPicker && <Picker pickerStyle={{ width: "100%" }} onEmojiClick={(emoji) => { setComment((text) => text + emoji.emoji); setShowPicker(false); }} />}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="submit" type="submit" disabled={saving}>{saving ? "Saving review..." : "Submit review"}</button>
        </form>
      </Dialog>
    </Backdrop>
  );
};

export default WriteReview;

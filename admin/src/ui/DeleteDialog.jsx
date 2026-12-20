import { useState } from "react";
import Dialog from "@mui/material/Dialog";

const DeleteDialog = ({ title, description, doubleConfirm = false, onCancel, onConfirm, busy = false }) => {
  const [confirming, setConfirming] = useState(false);

  return (
    <Dialog open onClose={() => { if (!busy) onCancel(); }} aria-labelledby="delete-dialog-title"
      aria-describedby="delete-dialog-description" className="delete-dialog">
      <div className="delete-dialog-body">
        <h2 id="delete-dialog-title">{confirming ? "Confirm permanent deletion" : title}</h2>
        <p id="delete-dialog-description">{confirming ? "This action cannot be undone. Confirm to delete." : description}</p>
        <div className="delete-dialog-actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={busy}
            onClick={() => doubleConfirm && !confirming ? setConfirming(true) : onConfirm()}>
            {busy ? "Deleting..." : confirming ? "Delete permanently" : "Delete"}
          </button>
        </div>
      </div>
    </Dialog>
  );
};

export default DeleteDialog;

import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { storage } from "../firebase";
import { encodeImageToBlurhash } from "./BlurhashEncoder";

export const uploadCatalogImage = async (file) => {
  const name = `${Date.now()}-${file.name.replace(/[^\w.-]/g, "")}`;
  const task = await uploadBytes(ref(storage, `/Myntra Clone Images/${name}`), file);
  const raw = await getDownloadURL(task.ref);
  const url = raw.replace("https://firebasestorage.googleapis.com", "https://ik.imagekit.io/utywuh2nq");
  const blurHashUrl = await encodeImageToBlurhash(url).catch(() => undefined);
  return { url, name, ...(blurHashUrl ? { blurHashUrl } : {}) };
};

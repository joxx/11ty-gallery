export default {
  pageTitle: (data) => {
    if (data.album) return data.album.title;
    if (data.photo) return data.photo.caption || data.photo.alt;
    return null;
  },
};

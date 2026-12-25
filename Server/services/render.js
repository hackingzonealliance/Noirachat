exports.homeRoutes = (req, res) => {
  res.render("home", { page: "home" });
};
exports.video_chat = (req, res) => {
  res.render("chat", { mode: "video" });
};
exports.text_chat = (req, res) => {
  res.render("chat", { mode: "text" });
};

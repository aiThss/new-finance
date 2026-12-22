import { createApp } from "./app.mjs";

const port = Number(process.env.PORT) || 3000;
createApp().listen(port, () => console.log(`Túi Nhỏ đang chạy tại cổng ${port}`));

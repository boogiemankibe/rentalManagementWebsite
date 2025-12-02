import express from "express";
import dotenv from "dotenv";
dotenv.config();
import mpesaRoutes from "./routes/mpesa.js";

console.log("ENV CHECK:", {
  consumerKey: process.env.CONSUMER_KEY,
  consumerSecret: process.env.CONSUMER_SECRET,
  env: process.env.MPESA_ENV,
});
const app = express();
app.use(express.json());
// simple logger
app.use((req, res, next) => {
  console.log("Incoming:", req.method, req.url);
  next();
});


app.use("/mpesa", mpesaRoutes);

// debug callbacks from Daraja

app.post("/callbacks/validation", (req, res) => {
  console.log("C2B validation callback:", req.body);
  res.json({ ResultCode: 0, ResultDesc: "Accepted" });
});

app.post("/callbacks/confirmation", (req, res) => {
  console.log("C2B confirmation callback:", req.body);
  res.sendStatus(200);
});

const port = process.env.PORT || 3000;
app.listen(port, () =>
  console.log(`Server listening on http://localhost:${port}`)
);

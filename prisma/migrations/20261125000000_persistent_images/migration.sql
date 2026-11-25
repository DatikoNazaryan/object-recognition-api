CREATE TABLE "StoredImage" (
    "path" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "StoredImage_pkey" PRIMARY KEY ("path")
);

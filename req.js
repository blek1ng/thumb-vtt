process.loadEnvFile();

async function dispatch(inputs) {
    const res = await fetch(
        "https://api.github.com/repos/blek1ng/thumbnail-vtt/actions/workflows/thumbs.yml/dispatches",
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ ref: "main", inputs }),
        }
    );
    console.log(res.status); // sucesso = 204, sem corpo
}

const videoUrl = "https://videostream.rbrgm.workers.dev/?url=17f952c802628bacb158ac0615ed8b35abbb5132cb7979295fc804f19673b6a9afa2e26e56e00105f4b64a225bfee3af8d3a05825ac41eb9d110060f444e7419ad63e5784ce904f60fb9188dce907621&r=20";

// Série -> thumbs/serie_1402/S1E1/
await dispatch({
    type: "serie",
    id: "1402",
    season: "1",
    episode: "1",
    video_url: videoUrl,
    interval: "10"
});

// Filme -> thumbs/movie_293660/
//await dispatch({ type: "movie", id: "293660", video_url: videoUrl, interval: "10" });
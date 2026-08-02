"use client";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  const handleClick = () => {
    router.push("/Game");
  };
  return (
    <div className="flex justify-center">
      <div className="pt-8 font-mono max-w-5xl">
        <div className="grid gird-cols-1 md:grid-cols-2  gap-4">
          <div className="flex justify-center">
            <img src="/chessboard.png" alt="" className="max-w-96" />
          </div>
          <div className="pt-16">
            <div className="flex justify-center">
              <h1 className="text-4xl font-bold">
                Play chess online on the #3 Site!
              </h1>
            </div>
            <div className="mt-4 flex justify-center">
              <button
                className="bg-blue-500 hover:bg-blue-800 text-white font-bold py-2 px-4 rounded"
                onClick={handleClick}
              >
                Play Online
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

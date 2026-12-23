using System.Security.Cryptography;
using LoToPhoHoi.Api.Models;

namespace LoToPhoHoi.Api.Services;

public sealed record RowWinResult(bool HasWin, List<int> WinningRows);

public static class LotoRules
{
    public const int Rows = 9;
    public const int Cols = 9;
    public const int NumbersPerRow = 5;
    public const int MinNumber = 1;
    public const int MaxNumber = 90;

    public static (int Min, int Max) GetColumnRange(int colIndex)
    {
        if (colIndex == 0) return (1, 9);
        if (colIndex == Cols - 1) return (colIndex * 10, MaxNumber);
        return (colIndex * 10, colIndex * 10 + 9);
    }

    public static string GetTicketSignature(List<List<int?>> grid)
    {
        var sig = string.Join('|', grid.Select(row =>
            string.Join(',', row.Select(cell => cell.HasValue ? cell.Value.ToString() : "_"))
        ));
        return sig.Length > 300 ? sig[..300] : sig;
    }

    public static List<int> CreateShuffledPool1To90()
    {
        var pool = Enumerable.Range(MinNumber, MaxNumber - MinNumber + 1).ToList();
        for (int i = pool.Count - 1; i > 0; i--)
        {
            int j = RandomNumberGenerator.GetInt32(i + 1);
            (pool[i], pool[j]) = (pool[j], pool[i]);
        }
        return pool;
    }

    public static LotoTicketDto GenerateTicket(int? seed = null)
    {
        var resolvedSeed = seed.HasValue && seed.Value > 0
            ? seed.Value
            : RandomNumberGenerator.GetInt32(1, 2_000_000_000);

        var rng = new Mulberry32((uint)resolvedSeed);

        // 1. Phân bổ số lượng phần tử mỗi cột (tổng = 45)
        var colCounts = Enumerable.Repeat(NumbersPerRow, Cols).ToArray();
        for (int step = 0; step < 24; step++)
        {
            int fromCol = (int)(rng.Next() * Cols);
            int toCol = (int)(rng.Next() * Cols);
            if (fromCol == toCol) continue;

            var (min, max) = GetColumnRange(toCol);
            int maxForTo = Math.Min(7, Math.Min(max - min + 1, Rows));
            if (colCounts[fromCol] > 3 && colCounts[toCol] < maxForTo)
            {
                colCounts[fromCol]--;
                colCounts[toCol]++;
            }
        }

        // 2. Tạo ma trận đánh dấu vị trí có số (Gale-Ryser)
        var remaining = (int[])colCounts.Clone();
        var mask = new bool[Rows, Cols];
        for (int r = 0; r < Rows; r++)
        {
            var orderedCols = Enumerable.Range(0, Cols)
                .Select(c => (Col: c, Remaining: remaining[c], Tie: rng.Next()))
                .OrderByDescending(x => x.Remaining)
                .ThenBy(x => x.Tie)
                .ToList();

            for (int k = 0; k < NumbersPerRow; k++)
            {
                int chosenCol = orderedCols[k].Col;
                mask[r, chosenCol] = true;
                remaining[chosenCol]--;
            }
        }

        // 3. Điền số theo đúng dải cột và sắp tăng dần từ trên xuống
        var grid = Enumerable.Range(0, Rows)
            .Select(_ => Enumerable.Repeat<int?>(null, Cols).ToList())
            .ToList();

        for (int c = 0; c < Cols; c++)
        {
            var (min, max) = GetColumnRange(c);
            var pool = Enumerable.Range(min, max - min + 1).ToList();
            Shuffle(pool, rng);

            var activeRows = new List<int>();
            for (int r = 0; r < Rows; r++)
            {
                if (mask[r, c]) activeRows.Add(r);
            }

            var picked = pool.Take(activeRows.Count).OrderBy(n => n).ToList();
            for (int idx = 0; idx < activeRows.Count; idx++)
            {
                grid[activeRows[idx]][c] = picked[idx];
            }
        }

        var suffix = (int)(rng.Next() * 100000);
        return new LotoTicketDto($"tkt_{resolvedSeed}_{suffix}", resolvedSeed, grid);
    }

    public static LotoTicketDto GenerateUniqueTicket(HashSet<string> excludedSignatures)
    {
        int cursor = RandomNumberGenerator.GetInt32(1, 1_000_000_000);
        for (int attempt = 1; attempt <= 200; attempt++)
        {
            var candidate = GenerateTicket(cursor);
            cursor = Math.Abs(cursor + 7919 + attempt);
            if (cursor == 0) cursor = attempt;
            var sig = GetTicketSignature(candidate.Grid);
            if (excludedSignatures.Add(sig))
            {
                return candidate;
            }
        }
        return GenerateTicket();
    }

    public static RowWinResult CheckRowWin(List<List<int?>> grid, IEnumerable<int> calledNumbers)
    {
        var calledSet = calledNumbers as HashSet<int> ?? calledNumbers.ToHashSet();
        var winningRows = new List<int>();

        for (int r = 0; r < grid.Count; r++)
        {
            var numbersInRow = grid[r].Where(c => c.HasValue).Select(c => c!.Value).ToList();
            if (numbersInRow.Count == NumbersPerRow && numbersInRow.All(calledSet.Contains))
            {
                winningRows.Add(r);
            }
        }

        return new RowWinResult(winningRows.Count > 0, winningRows);
    }

    private static void Shuffle(List<int> list, Mulberry32 rng)
    {
        for (int i = list.Count - 1; i > 0; i--)
        {
            int j = (int)(rng.Next() * (i + 1));
            (list[i], list[j]) = (list[j], list[i]);
        }
    }

    private sealed class Mulberry32(uint seed)
    {
        private uint _state = seed;

        public double Next()
        {
            unchecked
            {
                _state += 0x6d2b79f5u;
                uint t = _state;
                t = (t ^ (t >> 15)) * (1u | t);
                t ^= t + (t ^ (t >> 7)) * (61u | t);
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }
    }
}

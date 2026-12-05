using System;
using System.Threading.Tasks;

public static class CraftingClient
{
    public const string NotEnoughMaterials = "NOT_ENOUGH_MATERIALS";
    public const string CraftingBusy = "CRAFTING_BUSY";

    public static event Action<CraftingCompletedMessage> Completed;

    public static async Task<RecipeListResponse> FetchRecipes()
    {
        RecipeListResponse response = await ApiClient.Instance.Get<RecipeListResponse>("/crafting/recipes");
        return response ?? new RecipeListResponse { Recipes = new RecipeDto[0] };
    }

    public static async Task<CraftingJobDto> Craft(string recipeKey, int times)
    {
        CraftRequestDto request = new CraftRequestDto { RecipeKey = recipeKey, Times = times };
        CraftResponse response = await ApiClient.Instance.Post<CraftResponse>("/crafting/craft", request);
        return response?.Job;
    }

    public static Task Cancel()
    {
        return ApiClient.Instance.Post("/crafting/cancel", new { });
    }

    public static void RaiseCompleted(CraftingCompletedMessage message)
    {
        Completed?.Invoke(message);
    }
}
